use crate::schema::{CsvOptions, InputFormat, InputSpec};
use serde::de::{DeserializeSeed, SeqAccess, Visitor};
use serde_json::{Map, Value};
use std::collections::BTreeMap;
use std::fmt;
use std::fs::File;
use std::io::{BufRead, BufReader};
use thiserror::Error;

#[derive(Debug, Clone)]
pub struct RawRow {
    pub row_index: u64,
    pub fields: BTreeMap<String, Option<String>>,
    pub raw_json: Value,
}

#[derive(Debug, Clone)]
pub struct ParseRowError {
    pub row_index: u64,
    pub error_code: String,
    pub error_detail: String,
    pub raw_record: Value,
}

#[derive(Debug, Error)]
pub enum StreamError {
    #[error("failed to open input file '{path}': {source}")]
    OpenFile {
        path: String,
        #[source]
        source: std::io::Error,
    },
    #[error("I/O error while reading input: {0}")]
    Io(#[from] std::io::Error),
    #[error("invalid CSV header: {0}")]
    CsvHeader(String),
    #[error("invalid JSON document structure: {0}")]
    JsonStructure(String),
    #[error("callback execution error: {0}")]
    Callback(String),
}

/// Streams records from CSV, JSON array, or JSONL without loading the entire file into memory.
pub fn stream_input<F>(input: &InputSpec, mut on_record: F) -> Result<(), StreamError>
where
    F: FnMut(Result<RawRow, ParseRowError>) -> Result<(), String>,
{
    match input.format {
        InputFormat::Csv | InputFormat::Txt => {
            stream_csv(&input.file_path, &input.csv_options, &mut on_record)
        }
        InputFormat::Json => stream_json(&input.file_path, &mut on_record),
        InputFormat::Jsonl => stream_jsonl(&input.file_path, &mut on_record),
        InputFormat::Xlsx | InputFormat::Xml | InputFormat::Zip | InputFormat::Pdf => {
            Err(StreamError::Callback(format!(
                "format {:?} must be pre-normalized to JSONL/CSV by the collector gateway before Rust streaming",
                input.format
            )))
        }
    }
}

fn stream_csv<F>(path: &str, opts: &CsvOptions, on_record: &mut F) -> Result<(), StreamError>
where
    F: FnMut(Result<RawRow, ParseRowError>) -> Result<(), String>,
{
    let file = File::open(path).map_err(|source| StreamError::OpenFile {
        path: path.to_string(),
        source,
    })?;
    let reader = BufReader::with_capacity(64 * 1024, file);
    let delimiter = opts.delimiter.as_bytes()[0];
    let trim = if opts.trim_fields {
        csv::Trim::All
    } else {
        csv::Trim::None
    };

    let mut csv_reader = csv::ReaderBuilder::new()
        .delimiter(delimiter)
        .has_headers(opts.has_headers)
        .flexible(true)
        .trim(trim)
        .from_reader(reader);

    let headers: Vec<String> = if opts.has_headers {
        let header_bytes = csv_reader
            .byte_headers()
            .map_err(|e| StreamError::CsvHeader(e.to_string()))?;
        let mut parsed = Vec::with_capacity(header_bytes.len());
        for (idx, field) in header_bytes.iter().enumerate() {
            let s = std::str::from_utf8(field)
                .map_err(|e| StreamError::CsvHeader(format!("non-UTF8 header at col {}: {}", idx, e)))?;
            let cleaned = s.trim_start_matches('\u{feff}').trim();
            parsed.push(cleaned.to_string());
        }
        parsed
    } else {
        Vec::new()
    };

    let mut byte_record = csv::ByteRecord::new();
    let mut row_index: u64 = 0;

    loop {
        match csv_reader.read_byte_record(&mut byte_record) {
            Ok(false) => break,
            Ok(true) => {
                row_index += 1;
                let parsed = parse_csv_byte_record(row_index, &headers, &byte_record, opts.trim_fields);
                on_record(parsed).map_err(StreamError::Callback)?;
            }
            Err(err) => {
                row_index += 1;
                let parse_err = ParseRowError {
                    row_index,
                    error_code: "CSV_PARSE_ERROR".to_string(),
                    error_detail: err.to_string(),
                    raw_record: Value::String(format!("unreadable CSV record at row {}", row_index)),
                };
                on_record(Err(parse_err)).map_err(StreamError::Callback)?;
            }
        }
    }

    Ok(())
}

fn parse_csv_byte_record(
    row_index: u64,
    headers: &[String],
    record: &csv::ByteRecord,
    trim_fields: bool,
) -> Result<RawRow, ParseRowError> {
    let mut fields = BTreeMap::new();
    let mut raw_map = Map::new();

    for (idx, raw_bytes) in record.iter().enumerate() {
        let key = headers
            .get(idx)
            .cloned()
            .unwrap_or_else(|| format!("col_{}", idx));
        match std::str::from_utf8(raw_bytes) {
            Ok(text) => {
                let value = if trim_fields { text.trim() } else { text };
                raw_map.insert(key.clone(), Value::String(value.to_string()));
                if value.is_empty() {
                    fields.insert(key, None);
                } else {
                    fields.insert(key, Some(value.to_string()));
                }
            }
            Err(err) => {
                let lossy = String::from_utf8_lossy(raw_bytes).into_owned();
                raw_map.insert(key.clone(), Value::String(lossy));
                return Err(ParseRowError {
                    row_index,
                    error_code: "INVALID_UTF8".to_string(),
                    error_detail: format!("column '{}' contains invalid UTF-8: {}", key, err),
                    raw_record: Value::Object(raw_map),
                });
            }
        }
    }

    Ok(RawRow {
        row_index,
        fields,
        raw_json: Value::Object(raw_map),
    })
}

fn stream_json<F>(path: &str, on_record: &mut F) -> Result<(), StreamError>
where
    F: FnMut(Result<RawRow, ParseRowError>) -> Result<(), String>,
{
    let file = File::open(path).map_err(|source| StreamError::OpenFile {
        path: path.to_string(),
        source,
    })?;
    let mut reader = BufReader::with_capacity(64 * 1024, file);

    // Peek the first non-whitespace byte to distinguish a JSON array from NDJSON/object.
    let first_byte = loop {
        let buf = reader.fill_buf()?;
        if buf.is_empty() {
            return Ok(());
        }
        if let Some(pos) = buf.iter().position(|b| !b.is_ascii_whitespace()) {
            let b = buf[pos];
            reader.consume(pos);
            break b;
        }
        let len = buf.len();
        reader.consume(len);
    };

    if first_byte == b'[' {
        let mut de = serde_json::Deserializer::from_reader(reader);
        let mut callback_error: Option<String> = None;
        let seed = JsonArrayStreamSeed {
            on_record,
            callback_error: &mut callback_error,
        };
        if let Err(err) = seed.deserialize(&mut de) {
            if let Some(cb_err) = callback_error {
                return Err(StreamError::Callback(cb_err));
            }
            return Err(StreamError::JsonStructure(err.to_string()));
        }
        if let Some(cb_err) = callback_error {
            return Err(StreamError::Callback(cb_err));
        }
        Ok(())
    } else if first_byte == b'{' {
        // Support newline-delimited JSON objects or a single root object containing an array field.
        let mut stream = serde_json::Deserializer::from_reader(reader).into_iter::<Value>();
        let mut row_index: u64 = 0;
        while let Some(item) = stream.next() {
            match item {
                Ok(Value::Object(map)) => {
                    if row_index == 0 {
                        if let Some(arr) = extract_envelope_array(&map) {
                            for elem in arr {
                                row_index += 1;
                                let parsed = json_value_to_raw_row(row_index, elem);
                                on_record(parsed).map_err(StreamError::Callback)?;
                            }
                            continue;
                        }
                    }
                    row_index += 1;
                    let parsed = json_value_to_raw_row(row_index, Value::Object(map));
                    on_record(parsed).map_err(StreamError::Callback)?;
                }
                Ok(other) => {
                    row_index += 1;
                    let err = ParseRowError {
                        row_index,
                        error_code: "JSON_NOT_OBJECT".to_string(),
                        error_detail: "expected JSON object for record".to_string(),
                        raw_record: other,
                    };
                    on_record(Err(err)).map_err(StreamError::Callback)?;
                }
                Err(err) => {
                    return Err(StreamError::JsonStructure(err.to_string()));
                }
            }
        }
        Ok(())
    } else {
        Err(StreamError::JsonStructure(format!(
            "unexpected leading byte '{}' in JSON file",
            first_byte as char
        )))
    }
}

fn extract_envelope_array(map: &Map<String, Value>) -> Option<Vec<Value>> {
    for key in ["items", "data", "records", "works"] {
        if let Some(Value::Array(arr)) = map.get(key) {
            if map.len() <= 3 {
                return Some(arr.clone());
            }
        }
    }
    None
}

fn stream_jsonl<F>(path: &str, on_record: &mut F) -> Result<(), StreamError>
where
    F: FnMut(Result<RawRow, ParseRowError>) -> Result<(), String>,
{
    let file = File::open(path).map_err(|source| StreamError::OpenFile {
        path: path.to_string(),
        source,
    })?;
    let mut reader = BufReader::with_capacity(64 * 1024, file);
    let mut line = String::new();
    let mut row_index: u64 = 0;

    loop {
        line.clear();
        let bytes = reader.read_line(&mut line)?;
        if bytes == 0 {
            break;
        }
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        row_index += 1;
        match serde_json::from_str::<Value>(trimmed) {
            Ok(val) => {
                let parsed = json_value_to_raw_row(row_index, val);
                on_record(parsed).map_err(StreamError::Callback)?;
            }
            Err(err) => {
                let parse_err = ParseRowError {
                    row_index,
                    error_code: "JSON_PARSE_ERROR".to_string(),
                    error_detail: err.to_string(),
                    raw_record: Value::String(trimmed.to_string()),
                };
                on_record(Err(parse_err)).map_err(StreamError::Callback)?;
            }
        }
    }
    Ok(())
}

struct JsonArrayStreamSeed<'a, F> {
    on_record: &'a mut F,
    callback_error: &'a mut Option<String>,
}

impl<'de, 'a, F> DeserializeSeed<'de> for JsonArrayStreamSeed<'a, F>
where
    F: FnMut(Result<RawRow, ParseRowError>) -> Result<(), String>,
{
    type Value = ();

    fn deserialize<D>(self, deserializer: D) -> Result<Self::Value, D::Error>
    where
        D: serde::Deserializer<'de>,
    {
        deserializer.deserialize_seq(JsonArrayStreamVisitor {
            on_record: self.on_record,
            callback_error: self.callback_error,
        })
    }
}

struct JsonArrayStreamVisitor<'a, F> {
    on_record: &'a mut F,
    callback_error: &'a mut Option<String>,
}

impl<'de, 'a, F> Visitor<'de> for JsonArrayStreamVisitor<'a, F>
where
    F: FnMut(Result<RawRow, ParseRowError>) -> Result<(), String>,
{
    type Value = ();

    fn expecting(&self, formatter: &mut fmt::Formatter) -> fmt::Result {
        formatter.write_str("a JSON array of record objects")
    }

    fn visit_seq<A>(self, mut seq: A) -> Result<Self::Value, A::Error>
    where
        A: SeqAccess<'de>,
    {
        let mut row_index: u64 = 0;
        while let Some(elem) = seq.next_element::<Value>()? {
            row_index += 1;
            let parsed = json_value_to_raw_row(row_index, elem);
            if let Err(cb_err) = (self.on_record)(parsed) {
                *self.callback_error = Some(cb_err);
                return Err(serde::de::Error::custom("callback failed"));
            }
        }
        Ok(())
    }
}

fn json_value_to_raw_row(row_index: u64, val: Value) -> Result<RawRow, ParseRowError> {
    let map = match &val {
        Value::Object(m) => m,
        _ => {
            return Err(ParseRowError {
                row_index,
                error_code: "JSON_NOT_OBJECT".to_string(),
                error_detail: "each JSON record must be an object".to_string(),
                raw_record: val,
            });
        }
    };

    let mut fields = BTreeMap::new();
    for (k, v) in map {
        let normalized = match v {
            Value::Null => None,
            Value::String(s) => {
                let t = s.trim();
                if t.is_empty() {
                    None
                } else {
                    Some(t.to_string())
                }
            }
            Value::Number(n) => Some(n.to_string()),
            Value::Bool(b) => Some(b.to_string()),
            other => Some(other.to_string()),
        };
        fields.insert(k.trim().to_string(), normalized);
    }

    Ok(RawRow {
        row_index,
        fields,
        raw_json: val,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use tempfile::NamedTempFile;

    #[test]
    fn streams_csv_with_extra_and_missing_columns() {
        let mut file = NamedTempFile::new().unwrap();
        writeln!(file, "a,b").unwrap();
        writeln!(file, "1,2,extra_col").unwrap();
        writeln!(file, "3").unwrap();

        let input = InputSpec {
            file_path: file.path().to_string_lossy().into_owned(),
            format: InputFormat::Csv,
            csv_options: CsvOptions::default(),
            batch_size: 10,
        };

        let mut rows = Vec::new();
        stream_input(&input, |res| {
            rows.push(res.unwrap());
            Ok(())
        })
        .unwrap();

        assert_eq!(rows.len(), 2);
        assert_eq!(rows[0].fields.get("a").unwrap().as_deref(), Some("1"));
        assert_eq!(rows[0].fields.get("col_2").unwrap().as_deref(), Some("extra_col"));
        assert_eq!(rows[1].fields.get("a").unwrap().as_deref(), Some("3"));
        assert!(!rows[1].fields.contains_key("b"));
    }

    #[test]
    fn streams_json_array_elements() {
        let mut file = NamedTempFile::new().unwrap();
        writeln!(file, r#"[{{"work_code":"W-1","progress_pct":45.5}},{{"work_code":"W-2","progress_pct":100}}]"#).unwrap();

        let input = InputSpec {
            file_path: file.path().to_string_lossy().into_owned(),
            format: InputFormat::Json,
            csv_options: CsvOptions::default(),
            batch_size: 10,
        };

        let mut rows = Vec::new();
        stream_input(&input, |res| {
            rows.push(res.unwrap());
            Ok(())
        })
        .unwrap();

        assert_eq!(rows.len(), 2);
        assert_eq!(rows[0].fields.get("work_code").unwrap().as_deref(), Some("W-1"));
        assert_eq!(rows[1].fields.get("progress_pct").unwrap().as_deref(), Some("100"));
    }
}
