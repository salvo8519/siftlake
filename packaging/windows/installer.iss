; Universal Data Collector - Windows Standalone Installer (Inno Setup 6+)
; Installs collector.exe and rust-engine.exe without overwriting user configuration.

#ifndef AppVersion
  #define AppVersion "0.1.0"
#endif

#define AppName "Universal Data Collector"
#define AppPublisher "Universal Data Collector Engineering"
#define AppExeName "collector.exe"

[Setup]
AppId={{8D4F62C1-43A2-4C1F-9B61-5E8B32A7D401}
AppName={#AppName}
AppVersion={#AppVersion}
AppPublisher={#AppPublisher}
DefaultDirName={autopf}\UniversalDataCollector
DefaultGroupName={#AppName}
PrivilegesRequired=admin
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
Compression=lzma2/ultra64
SolidCompression=yes
WizardStyle=modern
OutputDir=..\..\dist\windows
OutputBaseFilename=UniversalDataCollector-Setup-{#AppVersion}-x64
ChangesEnvironment=yes

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"
Name: "italian"; MessagesFile: "compiler:Languages\Italian.isl"

[Tasks]
Name: "addpath"; Description: "Add collector CLI to system PATH"; GroupDescription: "System Integration:"
Name: "schedtask"; Description: "Register Windows Scheduled Task (runs daemon at startup)"; GroupDescription: "Service Mode:"; Flags: unchecked

[Dirs]
Name: "{commonappdata}\UniversalDataCollector"; Permissions: admins-full
Name: "{commonappdata}\UniversalDataCollector\staging"; Permissions: admins-full
Name: "{commonappdata}\UniversalDataCollector\logs"; Permissions: admins-full

[Files]
; Binaries are replaced on upgrade
Source: "..\..\dist\bin\windows-amd64\collector.exe"; DestDir: "{app}\bin"; Flags: ignoreversion
Source: "..\..\dist\bin\windows-amd64\rust-engine.exe"; DestDir: "{app}\bin"; Flags: ignoreversion
Source: "..\..\migrations\001_init.sql"; DestDir: "{app}\migrations"; Flags: ignoreversion

; User configuration templates: NEVER overwrite existing user config during upgrades
Source: "..\..\config\sources.example.yaml"; DestDir: "{commonappdata}\UniversalDataCollector"; DestName: "sources.yaml"; Flags: onlyifdoesntexist uninsneveruninstall
Source: "..\..\.env.example"; DestDir: "{commonappdata}\UniversalDataCollector"; DestName: ".env"; Flags: onlyifdoesntexist uninsneveruninstall

[Registry]
Root: HKLM; Subkey: "SYSTEM\CurrentControlSet\Control\Session Manager\Environment"; ValueType: expandsz; ValueName: "Path"; ValueData: "{olddata};{app}\bin"; Tasks: addpath; Check: NeedsAddPath(ExpandConstant('{app}\bin'))

[Run]
; Optionally register startup scheduled task running go-collector daemon
Filename: "schtasks.exe"; Parameters: "/Create /TN ""UniversalDataCollectorDaemon"" /TR ""\""{app}\bin\collector.exe\"" daemon --config \""{commonappdata}\UniversalDataCollector\sources.yaml\"""" /SC ONSTART /RU SYSTEM /RL HIGHEST /F"; Flags: runhidden waituntilterminated; Tasks: schedtask

[UninstallRun]
Filename: "schtasks.exe"; Parameters: "/Delete /TN ""UniversalDataCollectorDaemon"" /F"; Flags: runhidden waituntilterminated; RunOnceId: "RemoveUDCSchedTask"

[Code]
function NeedsAddPath(Param: string): boolean;
var
  OrigPath: string;
begin
  if not RegQueryStringValue(HKEY_LOCAL_MACHINE,
    'SYSTEM\CurrentControlSet\Control\Session Manager\Environment',
    'Path', OrigPath)
  then begin
    Result := True;
    exit;
  end;
  Result := Pos(';' + Uppercase(Param) + ';', ';' + Uppercase(OrigPath) + ';') = 0;
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  ResultCode: Integer;
begin
  // Stop running collector process gracefully before replacing binaries
  Exec('taskkill.exe', '/IM collector.exe /F', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  Result := '';
end;
