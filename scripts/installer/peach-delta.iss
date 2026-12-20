; Peach Windows 增量更新安装包：仅包含相对上一版改动过的文件（约 1-2 MB），
; 自动定位已安装的 Peach 目录，停止托盘后原地覆盖更新并重新启动。

#ifndef AppVersion
  #error 缺少 /DAppVersion
#endif
#ifndef BaseVersion
  #error 缺少 /DBaseVersion
#endif
#ifndef SourceDir
  #error 缺少 /DSourceDir
#endif
#ifndef OutputDir
  #define OutputDir "."
#endif

[Setup]
AppId={{02D9748A-78F6-4866-AC75-918177194DAB}
AppName=Peach
AppVersion={#AppVersion}
VersionInfoVersion={#AppVersion}
AppVerName=Peach {#AppVersion} (增量更新自 {#BaseVersion})
AppPublisher=Peach
AppPublisherURL=https://github.com/bhwa233/peach
PrivilegesRequired=lowest
DefaultDirName={userpf}\Peach
DisableDirPage=no
UsePreviousAppDir=yes
DisableProgramGroupPage=yes
CreateUninstallRegKey=no
Uninstallable=no
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputDir={#OutputDir}
OutputBaseFilename=Peach-{#AppVersion}-windows-x64-from-{#BaseVersion}-setup
SetupIconFile=..\..\resources\peach.ico
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
CloseApplications=yes
RestartApplications=no

[Languages]
Name: "chs"; MessagesFile: "ChineseSimplified.isl"

[Files]
Source: "{#SourceDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Run]
Filename: "{app}\Peach.exe"; Parameters: "--show"; Description: "启动 Peach"; Flags: nowait postinstall skipifsilent

[Code]
function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  ExePath: String;
  ResultCode: Integer;
begin
  Result := '';
  ExePath := ExpandConstant('{app}\Peach.exe');
  if FileExists(ExePath) then
  begin
    Exec(ExePath, '--installer-stop', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  end;
  Exec('taskkill.exe', '/F /IM PeachWindow.exe', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
end;
