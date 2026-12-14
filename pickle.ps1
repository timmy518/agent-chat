# Windows accessibility adapter for the visible Pickle chat only.
# No global input, clipboard access, keystroke injection or access to app storage.
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [System.Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
$payload = [Console]::ReadLine() | ConvertFrom-Json
$package = Get-AppxPackage -Name Pickle.Desktop
if ($package.PackageFamilyName -ne 'Pickle.Desktop_kjx22g8qze1fg' -or !$package.InstallLocation) { throw 'Package unavailable' }
$windows = @(Get-Process -Name PickleWindows | Where-Object {
  $_.MainWindowHandle -ne [IntPtr]::Zero -and
  $_.Path.StartsWith($package.InstallLocation + '\', [StringComparison]::OrdinalIgnoreCase) -and
  (!$payload.handle -or $_.MainWindowHandle.ToInt64() -eq $payload.handle)
})
if ($windows.Count -ne 1) { throw 'Select one Pickle window' }
$handle = $windows[0].MainWindowHandle
$window = [System.Windows.Automation.AutomationElement]::FromHandle($handle)
$scope = [System.Windows.Automation.TreeScope]::Descendants
function Get-PickleControls([System.Windows.Automation.ControlType]$Kind) {
  $filter = [System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::ControlTypeProperty, $Kind)
  $window.FindAll($scope, $filter)
}
$fields = @(Get-PickleControls ([System.Windows.Automation.ControlType]::Edit) | Where-Object {
  $_.Current.IsEnabled -and !$_.Current.IsOffscreen -and !$_.Current.IsPassword -and
  ($_.Current.Name + ' ' + $_.Current.HelpText + ' ' + $_.Current.AutomationId) -match 'message|chat|ask pickle|메시지|메세지|피클에게|채팅|대화 입력'
})
if ($fields.Count -ne 1) { throw 'No unique chat editor' }
$field = $fields[0]
$reader = $field.GetCurrentPattern([System.Windows.Automation.TextPattern]::Pattern)
if ($reader.DocumentRange.GetText(-1).Trim()) { throw 'Editor not empty' }
$result = @{ handle = $handle.ToInt64() }
$walker = [System.Windows.Automation.TreeWalker]::RawViewWalker
$chat = $walker.GetParent($field)
if ($chat.Current.ClassName -ne 'chat_room') { throw 'Open the main Pickle chat' }
$mainChat = @(Get-PickleControls ([System.Windows.Automation.ControlType]::Button) | Where-Object {
  $_.Current.Name -match '^(기본 채팅|Main chat|Default chat)$'
})
if ($mainChat.Count -ne 1) { throw 'Unknown chat view' }
if ($payload.body) {
  if ($payload.marker -cnotmatch '^AC[a-f0-9]{24}$') { throw 'Invalid marker' }
  $draft = ($payload.body -replace '[\p{Cc}\u2028\u2029]+',' ').Trim()
  if (!$draft -or $draft.Length -gt 24000) { throw 'Invalid draft' }
  $pattern = $null
  if ($field.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern,[ref]$pattern)) {
    if ($pattern.Current.IsReadOnly) { throw 'Read-only' }
    $pattern.SetValue($draft)
  } else {
    # The WinUI RichEditBox implements TextPattern but not ValuePattern.
    # Address only the verified chat's own input site, never the system keyboard.
    if ($field.Current.ClassName -ne 'RichEditBox') { throw 'Unsupported editor' }
    $site = $chat
    while ($site -and !$site.Current.NativeWindowHandle) { $site = $walker.GetParent($site) }
    if ($site.Current.ClassName -ne 'InputSiteWindowClass' -or $site.Current.ProcessId -ne $windows[0].Id) { throw 'Unexpected input site' }
    $target = [IntPtr]$site.Current.NativeWindowHandle
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class PickleChatInput {
  [DllImport("user32.dll", CharSet=CharSet.Unicode)]
  private static extern IntPtr SendMessageTimeout(IntPtr window, uint message, UIntPtr w, IntPtr l, uint flags, uint timeout, out UIntPtr result);
  [DllImport("user32.dll")] private static extern bool IsChild(IntPtr parent, IntPtr child);
  public static void Type(IntPtr parent, IntPtr site, string part) {
    foreach (char ch in part) {
      UIntPtr result;
      if (char.IsControl(ch) || !IsChild(parent,site) ||
          SendMessageTimeout(site,0x102,new UIntPtr(ch),new IntPtr(1),2,3000,out result)==IntPtr.Zero)
        throw new InvalidOperationException();
    }
  }
}
'@
    $field.SetFocus()
    Start-Sleep -Milliseconds 250
    for ($i=0; $i -lt $draft.Length; $i+=32) {
      if (!$field.Current.HasKeyboardFocus -or $field.Current.IsOffscreen -or $field.Current.IsPassword) { throw 'Focus lost' }
      if (!$i -and $reader.DocumentRange.GetText(-1).Trim()) { throw 'New draft appeared' }
      [PickleChatInput]::Type($handle,$target,$draft.Substring($i,[Math]::Min(32,$draft.Length-$i)))
      Start-Sleep -Milliseconds 12
    }
  }
  Start-Sleep -Milliseconds 300
  $send = @(Get-PickleControls ([System.Windows.Automation.ControlType]::Button) | Where-Object {
    $_.Current.IsEnabled -and !$_.Current.IsOffscreen -and
    $_.Current.Name -match '^(send( message)?|전송|보내기|메시지 (전송|보내기))$'
  })
  if ($reader.DocumentRange.GetText(-1).Trim() -cne $draft) { throw 'Check unsent draft' }
  if ($send.Count -ne 1) { throw 'No unique send button' }
  $send[0].GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
  $until = [DateTime]::UtcNow.AddMinutes(8)
  do {
    Start-Sleep -Milliseconds 1000
    $lines = @(Get-PickleControls ([System.Windows.Automation.ControlType]::ListItem) | Where-Object {
      $_.Current.ClassName -eq 'chat_row' -and !$_.Current.IsOffscreen
    } | ForEach-Object {
      $line = $_.Current.Name.Trim() -replace '^[^,\r\n]{1,80},\s*',''
      if ($line.StartsWith($payload.marker + ' ') -and $line.EndsWith(' END' + $payload.marker)) { $line }
    })
    if ($lines.Count -gt 1) { throw 'Ambiguous response' }
    if ($lines.Count -eq 1) { $result.line = $lines[0]; break }
  } while ([DateTime]::UtcNow -lt $until)
  if (!$result.line) { throw 'No matching response' }
}
[Console]::WriteLine(($result | ConvertTo-Json -Compress))
