package storage

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	awsconfig "github.com/aws/aws-sdk-go-v2/config"
	"github.com/aws/aws-sdk-go-v2/credentials"
	"github.com/aws/aws-sdk-go-v2/service/s3"
	"github.com/aws/aws-sdk-go-v2/service/s3/types"
	"github.com/universal-data-collector/go-collector/internal/config"
)

// RawArchiver stores immutable copies of fetched raw payloads on S3-compatible RustFS.
type RawArchiver interface {
	EnsureBucket(ctx context.Context) error
	UploadRaw(ctx context.Context, sourceID, runID, originalFilename, localFilePath, payloadSHA256 string, ts time.Time) (string, error)
}

type RustFSStorage struct {
	client *s3.Client
	bucket string
}

func NewRustFSStorage(ctx context.Context, cfg config.RustFSConfig) (*RustFSStorage, error) {
	awsCfg, err := awsconfig.LoadDefaultConfig(
		ctx,
		awsconfig.WithRegion(cfg.Region),
		awsconfig.WithCredentialsProvider(
			credentials.NewStaticCredentialsProvider(cfg.AccessKey, cfg.SecretKey, ""),
		),
	)
	if err != nil {
		return nil, fmt.Errorf("init rustfs s3 config: %w", err)
	}

	s3Client := s3.NewFromConfig(awsCfg, func(o *s3.Options) {
		o.BaseEndpoint = aws.String(cfg.Endpoint)
		o.UsePathStyle = cfg.ForcePathStyle
	})

	return &RustFSStorage{
		client: s3Client,
		bucket: cfg.Bucket,
	}, nil
}

func (r *RustFSStorage) EnsureBucket(ctx context.Context) error {
	_, err := r.client.HeadBucket(ctx, &s3.HeadBucketInput{
		Bucket: aws.String(r.bucket),
	})
	if err == nil {
		return nil
	}

	_, createErr := r.client.CreateBucket(ctx, &s3.CreateBucketInput{
		Bucket: aws.String(r.bucket),
	})
	if createErr != nil {
		var owned *types.BucketAlreadyOwnedByYou
		var exists *types.BucketAlreadyExists
		if errors.As(createErr, &owned) || errors.As(createErr, &exists) {
			return nil
		}
		return fmt.Errorf("create rustfs bucket %q: %w", r.bucket, createErr)
	}
	return nil
}

var unsafeFilenameChars = regexp.MustCompile(`[^a-zA-Z0-9._-]+`)

// BuildRawObjectKey builds the immutable landing zone key:
// raw/<source_id>/<YYYY-MM-DD>/<run_id>_<filename>
func BuildRawObjectKey(sourceID, runID, originalFilename string, ts time.Time) string {
	cleanName := filepath.Base(strings.TrimSpace(originalFilename))
	cleanName = unsafeFilenameChars.ReplaceAllString(cleanName, "_")
	if cleanName == "" || cleanName == "." || cleanName == ".." {
		cleanName = "payload.dat"
	}
	datePrefix := ts.UTC().Format("2006-01-02")
	return fmt.Sprintf("raw/%s/%s/%s_%s", sourceID, datePrefix, runID, cleanName)
}

func (r *RustFSStorage) UploadRaw(
	ctx context.Context,
	sourceID, runID, originalFilename, localFilePath, payloadSHA256 string,
	ts time.Time,
) (string, error) {
	file, err := os.Open(localFilePath)
	if err != nil {
		return "", fmt.Errorf("open staging file %q for rustfs upload: %w", localFilePath, err)
	}
	defer func() { _ = file.Close() }()

	key := BuildRawObjectKey(sourceID, runID, originalFilename, ts)
	_, err = r.client.PutObject(ctx, &s3.PutObjectInput{
		Bucket: aws.String(r.bucket),
		Key:    aws.String(key),
		Body:   file,
		Metadata: map[string]string{
			"source-id":      sourceID,
			"run-id":         runID,
			"payload-sha256": payloadSHA256,
		},
	})
	if err != nil {
		return "", fmt.Errorf("upload raw object s3://%s/%s to rustfs: %w", r.bucket, key, err)
	}

	return fmt.Sprintf("s3://%s/%s", r.bucket, key), nil
}
