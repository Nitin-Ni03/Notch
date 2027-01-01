# Persistent Windows Native Bridge for WinNotch
# Communicates via line-delimited JSON over stdin/stdout.
# Provides Core Audio Volume/Mute + Output Device Switching, WinRT GSMTC Media Control,
# WinRT Wi-Fi / Bluetooth / Airplane Mode toggles, silent DND & Night Light toggles,
# WMI Screen Brightness, System Metrics, Theme detection, and safe Utility Actions.

$ErrorActionPreference = 'SilentlyContinue'
[Console]::InputEncoding = [System.Text.Encoding]::UTF8
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8

# --- Core Audio COM Interop (Volume, Mute, Output Device List & Switcher) ---
$audioCode = @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;

public class AudioDeviceInfo
{
    public string id;
    public string name;
    public bool isDefault;
}

public static class WinNotchAudio
{
    [ComImport]
    [Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
    private class MMDeviceEnumerator {}

    [ComImport]
    [Guid("870AF99C-171D-4F9E-AF0D-E63DF40C2BC9")]
    private class PolicyConfigClient {}

    [Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IMMDeviceEnumerator
    {
        int EnumAudioEndpoints(int dataFlow, int dwStateMask, out IMMDeviceCollection ppDevices);
        int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice ppEndpoint);
    }

    [Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IMMDeviceCollection
    {
        int GetCount(out uint pcDevices);
        int Item(uint nDevice, out IMMDevice ppDevice);
    }

    [Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IMMDevice
    {
        int Activate(ref Guid iid, int dwClsCtx, IntPtr pActivationParams, [MarshalAs(UnmanagedType.IUnknown)] out object ppInterface);
        int OpenPropertyStore(int stgmAccess, out IPropertyStore ppProperties);
        int GetId([MarshalAs(UnmanagedType.LPWStr)] out string ppstrId);
        int GetState(out int pdwState);
    }

    [Guid("886d8eeb-8cf2-4446-8d02-cdba1dbdcf99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IPropertyStore
    {
        int GetCount(out uint cProps);
        int GetAt(uint iProp, out PROPERTYKEY pkey);
        int GetValue(ref PROPERTYKEY key, out PROPVARIANT pv);
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct PROPERTYKEY
    {
        public Guid fmtid;
        public uint pid;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct PROPVARIANT
    {
        public ushort vt, w1, w2, w3;
        public IntPtr p;
        public int p2;
    }

    [Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IAudioEndpointVolume
    {
        int RegisterControlChangeNotify(IntPtr pNotify);
        int UnregisterControlChangeNotify(IntPtr pNotify);
        int GetChannelCount(out int pnChannelCount);
        int SetMasterVolumeLevel(float fLevelDB, ref Guid pguidEventContext);
        int SetMasterVolumeLevelScalar(float fLevel, ref Guid pguidEventContext);
        int GetMasterVolumeLevel(out float pfLevelDB);
        int GetMasterVolumeLevelScalar(out float pfLevel);
        int SetChannelVolumeLevel(uint nChannel, float fLevelDB, ref Guid pguidEventContext);
        int SetChannelVolumeLevelScalar(uint nChannel, float fLevel, ref Guid pguidEventContext);
        int GetChannelVolumeLevel(uint nChannel, out float pfLevelDB);
        int GetChannelVolumeLevelScalar(uint nChannel, out float pfLevel);
        int SetMute([MarshalAs(UnmanagedType.Bool)] bool bMute, ref Guid pguidEventContext);
        int GetMute([MarshalAs(UnmanagedType.Bool)] out bool pbMute);
    }

    [Guid("f8679f50-850a-41cf-9c72-430f290290c8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IPolicyConfig
    {
        int GetMixFormat([MarshalAs(UnmanagedType.LPWStr)] string pszDeviceName, IntPtr ppFormat);
        int GetDeviceFormat([MarshalAs(UnmanagedType.LPWStr)] string pszDeviceName, bool bDefault, IntPtr ppFormat);
        int ResetDeviceFormat([MarshalAs(UnmanagedType.LPWStr)] string pszDeviceName);
        int SetDeviceFormat([MarshalAs(UnmanagedType.LPWStr)] string pszDeviceName, IntPtr pEndpointFormat, IntPtr mixFormat);
        int GetProcessingPeriod([MarshalAs(UnmanagedType.LPWStr)] string pszDeviceName, bool bDefault, IntPtr pmftDefaultPeriod, IntPtr pmftMinimumPeriod);
        int SetProcessingPeriod([MarshalAs(UnmanagedType.LPWStr)] string pszDeviceName, IntPtr pmftPeriod);
        int GetShareMode([MarshalAs(UnmanagedType.LPWStr)] string pszDeviceName, IntPtr pMode);
        int SetShareMode([MarshalAs(UnmanagedType.LPWStr)] string pszDeviceName, IntPtr mode);
        int GetPropertyValue([MarshalAs(UnmanagedType.LPWStr)] string pszDeviceName, bool bFxStore, IntPtr key, IntPtr pv);
        int SetPropertyValue([MarshalAs(UnmanagedType.LPWStr)] string pszDeviceName, bool bFxStore, IntPtr key, IntPtr pv);
        int SetDefaultEndpoint([MarshalAs(UnmanagedType.LPWStr)] string pszDeviceName, int role);
        int SetEndpointVisibility([MarshalAs(UnmanagedType.LPWStr)] string pszDeviceName, bool bVisible);
    }

    [DllImport("ole32.dll")]
    private static extern int PropVariantClear(ref PROPVARIANT pvar);

    private static IAudioEndpointVolume GetVolumeInterface()
    {
        var enumerator = (IMMDeviceEnumerator)(new MMDeviceEnumerator());
        IMMDevice device;
        Marshal.ThrowExceptionForHR(enumerator.GetDefaultAudioEndpoint(0, 1, out device));
        Guid iid = typeof(IAudioEndpointVolume).GUID;
        object obj;
        Marshal.ThrowExceptionForHR(device.Activate(ref iid, 23, IntPtr.Zero, out obj));
        return (IAudioEndpointVolume)obj;
    }

    [Guid("C02216F6-8C67-4B5B-9D00-D008E73E0064"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IMeter {
        [PreserveSig] int GetPeakValue(out float level);
    }
    private static IMeter meter;
    private static DateTime renew;
    public static float Peak() {
        try {
            if (meter==null || DateTime.UtcNow>=renew) {
                var enumerator=(IMMDeviceEnumerator)(new MMDeviceEnumerator());
                IMMDevice device;
                Marshal.ThrowExceptionForHR(enumerator.GetDefaultAudioEndpoint(0,1,out device));
                Guid iid=typeof(IMeter).GUID;
                object obj;
                Marshal.ThrowExceptionForHR(device.Activate(ref iid,23,IntPtr.Zero,out obj));
                meter=(IMeter)obj;
                renew=DateTime.UtcNow.AddSeconds(10);
            }
            float level;
            Marshal.ThrowExceptionForHR(meter.GetPeakValue(out level));
            return level;
        } catch { meter=null; return 0; }
    }

    public static int GetVolume()
    {
        var vol = GetVolumeInterface();
        float level;
        Marshal.ThrowExceptionForHR(vol.GetMasterVolumeLevelScalar(out level));
        return (int)Math.Round(level * 100.0);
    }

    public static void SetVolume(int percent)
    {
        if (percent < 0) percent = 0;
        if (percent > 100) percent = 100;
        var vol = GetVolumeInterface();
        Guid ctx = Guid.Empty;
        Marshal.ThrowExceptionForHR(vol.SetMasterVolumeLevelScalar(percent / 100.0f, ref ctx));
    }

    public static bool GetMute()
    {
        var vol = GetVolumeInterface();
        bool mute;
        Marshal.ThrowExceptionForHR(vol.GetMute(out mute));
        return mute;
    }

    public static void SetMute(bool mute)
    {
        var vol = GetVolumeInterface();
        Guid ctx = Guid.Empty;
        Marshal.ThrowExceptionForHR(vol.SetMute(mute, ref ctx));
    }

    public static AudioDeviceInfo[] ListOutputDevices()
    {
        var results = new List<AudioDeviceInfo>();
        var enumerator = (IMMDeviceEnumerator)(new MMDeviceEnumerator());
        string defId = "";
        try {
            IMMDevice defDev;
            if (enumerator.GetDefaultAudioEndpoint(0, 1, out defDev) == 0 && defDev != null) {
                defDev.GetId(out defId);
            }
        } catch {}

        IMMDeviceCollection col;
        // eRender = 0, DEVICE_STATE_ACTIVE = 1
        if (enumerator.EnumAudioEndpoints(0, 1, out col) != 0 || col == null)
            return results.ToArray();

        uint count = 0;
        col.GetCount(out count);
        var pk = new PROPERTYKEY { fmtid = new Guid("a45c254e-df1c-4efd-8020-67d146a850e0"), pid = 14 };

        for (uint i = 0; i < count; i++)
        {
            IMMDevice dev;
            if (col.Item(i, out dev) != 0 || dev == null) continue;
            string id = "";
            dev.GetId(out id);
            string name = "Audio Device " + (i + 1);
            try {
                IPropertyStore ps;
                if (dev.OpenPropertyStore(0, out ps) == 0 && ps != null) {
                    PROPVARIANT pv;
                    if (ps.GetValue(ref pk, out pv) == 0) {
                        if (pv.vt == 31 && pv.p != IntPtr.Zero) {
                            name = Marshal.PtrToStringUni(pv.p);
                        }
                        PropVariantClear(ref pv);
                    }
                }
            } catch {}
            results.Add(new AudioDeviceInfo {
                id = id,
                name = name,
                isDefault = string.Equals(id, defId, StringComparison.OrdinalIgnoreCase)
            });
        }
        return results.ToArray();
    }

    public static bool SetDefaultOutputDevice(string deviceId)
    {
        if (string.IsNullOrEmpty(deviceId)) return false;
        var pc = (IPolicyConfig)(new PolicyConfigClient());
        // Set for Console (0), Multimedia (1), Communications (2)
        int hr0 = pc.SetDefaultEndpoint(deviceId, 0);
        int hr1 = pc.SetDefaultEndpoint(deviceId, 1);
        int hr2 = pc.SetDefaultEndpoint(deviceId, 2);
        return (hr0 == 0 || hr1 == 0 || hr2 == 0);
    }

    [DllImport("user32.dll")]
    public static extern bool LockWorkStation();

    [DllImport("user32.dll")]
    public static extern IntPtr GetForegroundWindow();

    [StructLayout(LayoutKind.Sequential)]
    private struct Area { public int left,top,right,bottom; }
    [StructLayout(LayoutKind.Sequential)]
    private struct DisplayInfo { public int size; public Area bounds,work; public int flags; }
    [DllImport("user32.dll")] private static extern bool GetWindowRect(IntPtr hwnd,out Area area);
    [DllImport("user32.dll")] private static extern IntPtr MonitorFromWindow(IntPtr hwnd,int flags);
    [DllImport("user32.dll")] private static extern bool GetMonitorInfo(IntPtr h,ref DisplayInfo info);
    [DllImport("user32.dll")] private static extern IntPtr GetShellWindow();
    public static bool Fullscreen(){
        IntPtr h=GetForegroundWindow();
        Area a;
        DisplayInfo d=new DisplayInfo();
        d.size=Marshal.SizeOf(d);
        if(h==IntPtr.Zero || h==GetShellWindow() || !GetWindowRect(h,out a) ||
           !GetMonitorInfo(MonitorFromWindow(h,2),ref d))return false;
        return a.left==d.bounds.left && a.top==d.bounds.top && a.right==d.bounds.right && a.bottom==d.bounds.bottom;
    }

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern int GetWindowText(IntPtr hWnd, System.Text.StringBuilder text, int count);

    [DllImport("user32.dll")]
    public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
}
'@

try {
    Add-Type -TypeDefinition $audioCode -Language CSharp -ErrorAction Stop
    $script:AudioAvailable = $true
} catch {
    $script:AudioAvailable = $false
}

# --- WinRT Async Helper (GSMTC Media + Radios) ---
$script:WinRTAvailable = $false
$script:RadiosAvailable = $false
$script:MediaManager = $null
$script:LastThumbKey = ''
$script:LastThumbBase64 = $null

try {
    Add-Type -AssemblyName System.Windows.Forms
} catch {}

try {
    Add-Type -AssemblyName System.Runtime.WindowsRuntime
    $script:AsTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
        $_.Name -eq 'AsTask' -and
        $_.GetParameters().Count -eq 1 -and
        $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
    })[0]

    function Await-WinRT {
        param($WinRtTask, [Type]$ResultType, [switch]$KeepCollection)
        $asTask = $script:AsTaskGeneric.MakeGenericMethod($ResultType)
        $netTask = $asTask.Invoke($null, @($WinRtTask))
        $netTask.Wait(3000) | Out-Null
        if ($netTask.IsCompleted -and -not $netTask.IsFaulted) {
            if ($KeepCollection) { return ,$netTask.Result }
            return $netTask.Result
        }
        return $null
    }

    try {
        $null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
        $null = [Windows.Storage.Streams.DataReader, Windows.Storage.Streams, ContentType = WindowsRuntime]
        $null = [Windows.Storage.Streams.Buffer, Windows.Storage.Streams, ContentType = WindowsRuntime]
        $null = [Windows.Storage.Streams.InputStreamOptions, Windows.Storage.Streams, ContentType = WindowsRuntime]
        $script:MediaManager = Await-WinRT ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
        if ($script:MediaManager) { $script:WinRTAvailable = $true }
    } catch {}

    try {
        $null = [Windows.Devices.Radios.Radio, Windows.System.Devices, ContentType = WindowsRuntime]
        $null = [Windows.Devices.Radios.RadioState, Windows.System.Devices, ContentType = WindowsRuntime]
        $null = [Windows.Devices.Radios.RadioKind, Windows.System.Devices, ContentType = WindowsRuntime]
        $null = [Windows.Devices.Radios.RadioAccessStatus, Windows.System.Devices, ContentType = WindowsRuntime]
        $script:RadiosAvailable = $true
    } catch {}
} catch {}

# Remember Wi-Fi & BT states prior to toggling Airplane Mode
$script:AirplaneSaved = $null

# --- CPU Sampling State ---
$script:PrevCpuTotal = 0L
$script:PrevCpuIdle = 0L

$cpuTimeCode = @'
using System;
using System.Runtime.InteropServices;

public static class WinNotchCpu
{
    [StructLayout(LayoutKind.Sequential)]
    public struct FILETIME
    {
        public uint dwLowDateTime;
        public uint dwHighDateTime;
        public ulong ToUInt64() { return ((ulong)dwHighDateTime << 32) | dwLowDateTime; }
    }

    [DllImport("kernel32.dll", SetLastError = true)]
    public static extern bool GetSystemTimes(out FILETIME lpIdleTime, out FILETIME lpKernelTime, out FILETIME lpUserTime);

    public static ulong[] Sample()
    {
        FILETIME idle, kernel, user;
        if (!GetSystemTimes(out idle, out kernel, out user)) return null;
        return new ulong[] { idle.ToUInt64(), kernel.ToUInt64() + user.ToUInt64() };
    }
}
'@

try {
    Add-Type -TypeDefinition $cpuTimeCode -Language CSharp -ErrorAction Stop
    $init = [WinNotchCpu]::Sample()
    if ($init) {
        $script:PrevCpuIdle = $init[0]
        $script:PrevCpuTotal = $init[1]
    }
    $script:CpuApiAvailable = $true
} catch {
    $script:CpuApiAvailable = $false
}

# --- Theme Detection ---
function Get-WindowsLightTheme {
    try {
        $p = Get-ItemProperty -Path 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize' -ErrorAction Stop
        if ($null -ne $p.AppsUseLightTheme) {
            return ([int]$p.AppsUseLightTheme -eq 1)
        }
    } catch {}
    return $false
}

# --- Audio Helpers ---
function Get-AudioState {
    if (-not $script:AudioAvailable) {
        return @{ available = $false; volume = 0; muted = $false; devices = @(); activeDeviceId = '' }
    }
    try {
        $devs = @()
        $activeId = ''
        $rawDevs = [WinNotchAudio]::ListOutputDevices()
        foreach ($d in $rawDevs) {
            $devs += @{ id = $d.id; name = $d.name; isDefault = [bool]$d.isDefault }
            if ($d.isDefault) { $activeId = $d.id }
        }
        return @{
            available      = $true
            volume         = [WinNotchAudio]::GetVolume()
            muted          = [WinNotchAudio]::GetMute()
            devices        = $devs
            activeDeviceId = $activeId
        }
    } catch {
        return @{ available = $false; volume = 0; muted = $false; devices = @(); activeDeviceId = '' }
    }
}

# --- WinRT Radio Controls (Wi-Fi, Bluetooth, Airplane Mode) ---
function Get-RadioList {
    if (-not $script:RadiosAvailable) { return @() }
    try {
        $r = Await-WinRT ([Windows.Devices.Radios.Radio]::GetRadiosAsync()) ([System.Collections.Generic.IReadOnlyList[Windows.Devices.Radios.Radio]])
        if ($null -ne $r) { return $r }
    } catch {}
    return @()
}

function Get-QuickToggleStates {
    $wifiOn = $false
    $wifiAvail = $false
    $btOn = $false
    $btAvail = $false
    $allOff = $true
    $hasAnyRadio = $false

    $radios = Get-RadioList
    foreach ($r in $radios) {
        $hasAnyRadio = $true
        $isOn = ($r.State -eq [Windows.Devices.Radios.RadioState]::On)
        if ($isOn) { $allOff = $false }
        if ($r.Kind -eq [Windows.Devices.Radios.RadioKind]::WiFi) {
            $wifiAvail = $true
            $wifiOn = $isOn
        } elseif ($r.Kind -eq [Windows.Devices.Radios.RadioKind]::Bluetooth) {
            $btAvail = $true
            $btOn = $isOn
        }
    }

    $airplaneOn = ($hasAnyRadio -and $allOff)

    return @{
        wifiAvailable      = $wifiAvail
        wifi               = $wifiOn
        bluetoothAvailable = $btAvail
        bluetooth          = $btOn
        airplane           = $airplaneOn
        dnd                = (Get-DndState)
        nightLight         = (Get-NightLightState)
        windowsLightTheme  = (Get-WindowsLightTheme)
    }
}

function Set-SingleRadio([string]$kindName, [bool]$enable) {
    if (-not $script:RadiosAvailable) { return $false }
    try {
        $targetKind = if ($kindName -eq 'wifi') { [Windows.Devices.Radios.RadioKind]::WiFi } else { [Windows.Devices.Radios.RadioKind]::Bluetooth }
        $targetState = if ($enable) { [Windows.Devices.Radios.RadioState]::On } else { [Windows.Devices.Radios.RadioState]::Off }
        $radios = Get-RadioList
        $ok = $false
        foreach ($r in $radios) {
            if ($r.Kind -eq $targetKind) {
                $res = Await-WinRT ($r.SetStateAsync($targetState)) ([Windows.Devices.Radios.RadioAccessStatus])
                if ($res -eq [Windows.Devices.Radios.RadioAccessStatus]::Allowed) { $ok = $true }
            }
        }
        return $ok
    } catch { return $false }
}

function Set-AirplaneMode([bool]$enable) {
    if (-not $script:RadiosAvailable) { return $false }
    try {
        $radios = Get-RadioList
        if ($enable) {
            # Save current states before disabling all radios
            $saved = @{}
            foreach ($r in $radios) {
                $saved[[string]$r.Kind] = ($r.State -eq [Windows.Devices.Radios.RadioState]::On)
            }
            $script:AirplaneSaved = $saved
            foreach ($r in $radios) {
                Await-WinRT ($r.SetStateAsync([Windows.Devices.Radios.RadioState]::Off)) ([Windows.Devices.Radios.RadioAccessStatus]) | Out-Null
            }
        } else {
            foreach ($r in $radios) {
                $kindKey = [string]$r.Kind
                $restoreOn = $true
                if ($script:AirplaneSaved -and $script:AirplaneSaved.ContainsKey($kindKey)) {
                    $restoreOn = [bool]$script:AirplaneSaved[$kindKey]
                }
                if ($restoreOn) {
                    Await-WinRT ($r.SetStateAsync([Windows.Devices.Radios.RadioState]::On)) ([Windows.Devices.Radios.RadioAccessStatus]) | Out-Null
                }
            }
            $script:AirplaneSaved = $null
        }
        return $true
    } catch { return $false }
}

# --- Silent Do Not Disturb (Windows 11 CloudStore + Toast setting) ---
function Get-DndRegistryPath {
    try {
        $base = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\CloudStore\Store\DefaultAccount\Current'
        $item = Get-ChildItem -Path $base -ErrorAction SilentlyContinue |
            Where-Object { $_.PSChildName -like '*donotdisturb.quiethourssettings*' } | Select-Object -First 1
        if ($item) {
            $sub = Get-ChildItem -Path $item.PSPath -ErrorAction SilentlyContinue | Select-Object -First 1
            if ($sub) { return $sub.PSPath }
        }
    } catch {}
    return $null
}

function Get-DndState {
    # Check Windows 11 Quiet Hours CloudStore profile string
    try {
        $p = Get-DndRegistryPath
        if ($p) {
            $data = (Get-ItemProperty -Path $p -Name 'Data' -ErrorAction Stop).Data
            if ($data -and $data.Length -gt 24) {
                $txt = [System.Text.Encoding]::Unicode.GetString($data)
                if ($txt -match 'PriorityOnly|AlarmsOnly') { return $true }
                if ($txt -match 'Unrestricted') { return $false }
            }
        }
    } catch {}
    # Fallback to global toast toggle
    try {
        $ns = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Notifications\Settings'
        $val = (Get-ItemProperty -Path $ns -Name 'NOC_GLOBAL_SETTING_TOASTS_ENABLED' -ErrorAction SilentlyContinue).NOC_GLOBAL_SETTING_TOASTS_ENABLED
        if ($null -ne $val) { return ([int]$val -eq 0) }
    } catch {}
    return $false
}

function Set-DndState([bool]$enable) {
    $ok = $false
    # 1. Global toast notifications flag (works universally on Win10/11)
    try {
        $ns = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Notifications\Settings'
        if (-not (Test-Path $ns)) { New-Item -Path $ns -Force | Out-Null }
        $toastVal = if ($enable) { 0 } else { 1 }
        Set-ItemProperty -Path $ns -Name 'NOC_GLOBAL_SETTING_TOASTS_ENABLED' -Value $toastVal -Type DWord -Force -ErrorAction Stop
        $ok = $true
    } catch {}

    # 2. Windows 11 CloudStore DND profile switch (silent, no Settings window)
    try {
        $p = Get-DndRegistryPath
        if ($p) {
            $profile = if ($enable) { 'Microsoft.QuietHoursProfile.PriorityOnly' } else { 'Microsoft.QuietHoursProfile.Unrestricted' }
            $profBytes = [System.Text.Encoding]::Unicode.GetBytes($profile)
            $charLen = [byte]($profile.Length)
            $payloadLen = [byte]($profBytes.Length + 14)

            # Build Bond CompactBinary payload matching Windows 11 schema
            $now = [uint32]([DateTimeOffset]::UtcNow.ToUnixTimeSeconds())
            $tsBytes = @(
                [byte](($now -band 0x7F) -bor 0x80),
                [byte]((($now -shr 7) -band 0x7F) -bor 0x80),
                [byte]((($now -shr 14) -band 0x7F) -bor 0x80),
                [byte]((($now -shr 21) -band 0x7F) -bor 0x80),
                [byte](($now -shr 28) -band 0x0F)
            )
            $header = [byte[]](0x43, 0x42, 0x01, 0x00, 0x0A, 0x02, 0x01, 0x00, 0x2A, 0x06)
            $mid = [byte[]](0x2A, 0x2B, 0x0E, $payloadLen, 0x43, 0x42, 0x01, 0x00, 0xC2, 0x0A, 0x01, 0xD2, 0x14, $charLen)
            $tail = [byte[]](0xCA, 0x28, 0x00, 0x00, 0x00, 0x00, 0x00)
            [byte[]]$out = $header + $tsBytes + $mid + $profBytes + $tail
            Set-ItemProperty -Path $p -Name 'Data' -Value $out -Type Binary -Force -ErrorAction Stop
            $ok = $true
        }
    } catch {}
    return $ok
}

# --- Silent Night Light (Windows 11 CloudStore) ---
function Get-NightLightPaths {
    $paths = @()
    $base = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\CloudStore\Store\DefaultAccount\Current'
    try {
        $main = "$base\default`$windows.data.bluelightreduction.bluelightreductionstate\windows.data.bluelightreduction.bluelightreductionstate"
        if (Test-Path $main) { $paths += $main }
        $perDev = Get-ChildItem -Path $base -ErrorAction SilentlyContinue |
            Where-Object { $_.PSChildName -like '*bluelightreductionstateperdevice*' } | Select-Object -First 1
        if ($perDev) {
            $sub = Get-ChildItem -Path $perDev.PSPath -ErrorAction SilentlyContinue | Select-Object -First 1
            if ($sub) { $paths += $sub.PSPath }
        }
    } catch {}
    return $paths
}

function Get-NightLightState {
    $paths = Get-NightLightPaths
    foreach ($p in $paths) {
        try {
            $data = (Get-ItemProperty -Path $p -Name 'Data' -ErrorAction Stop).Data
            if ($data -and $data.Length -ge 25) {
                # Active flag byte is 0x10 right after inner CB header (43 42 01 00 10 00)
                if ($data.Length -ge 26) {
                    for ($i = 15; $i -lt [Math]::Min(32, $data.Length - 5); $i++) {
                        if ($data[$i] -eq 0x43 -and $data[$i+1] -eq 0x42 -and $data[$i+2] -eq 0x01 -and $data[$i+3] -eq 0x00) {
                            if ($data[$i+4] -eq 0x10 -and $data[$i+5] -eq 0x00) { return $true }
                            if ($data[$i+4] -eq 0x01 -and $data[$i+5] -eq 0x00) { return $false }
                        }
                    }
                }
            }
        } catch {}
    }
    return $false
}

function Set-NightLightState([bool]$enable) {
    $paths = Get-NightLightPaths
    if ($paths.Count -eq 0) { return $false }
    $updated = $false
    foreach ($p in $paths) {
        try {
            $cur = (Get-ItemProperty -Path $p -Name 'Data' -ErrorAction Stop).Data
            if (-not $cur -or $cur.Length -lt 10) { continue }

            $now = [uint32]([DateTimeOffset]::UtcNow.ToUnixTimeSeconds())
            $tsBytes = @(
                [byte](($now -band 0x7F) -bor 0x80),
                [byte]((($now -shr 7) -band 0x7F) -bor 0x80),
                [byte]((($now -shr 14) -band 0x7F) -bor 0x80),
                [byte]((($now -shr 21) -band 0x7F) -bor 0x80),
                [byte](($now -shr 28) -band 0x0F)
            )
            $header = [byte[]](0x43, 0x42, 0x01, 0x00, 0x0A, 0x02, 0x01, 0x00, 0x2A, 0x06)

            if ($enable) {
                # Update inner timestamp with current filetime varint (7-bit groups)
                $ft = [uint64]([DateTime]::UtcNow.ToFileTimeUtc())
                $ftList = New-Object System.Collections.Generic.List[byte]
                for ($k = 0; $k -lt 9; $k++) {
                    $b = [byte]($ft -band 0x7F)
                    $ft = $ft -shr 7
                    if ($ft -gt 0 -and $k -lt 8) { $b = [byte]($b -bor 0x80) }
                    $ftList.Add($b)
                    if ($ft -eq 0) { break }
                }
                $lenByte = [byte](0x0C + $ftList.Count)
                $inner = [byte[]](0x2A, 0x2B, 0x0E, $lenByte, 0x43, 0x42, 0x01, 0x00, 0x10, 0x00, 0xD0, 0x0A, 0x02, 0xC6, 0x14) + $ftList.ToArray() + [byte[]](0x00, 0x00, 0x00, 0x00)
            } else {
                $inner = [byte[]](0x2A, 0x2B, 0x0E, 0x06, 0x43, 0x42, 0x01, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00)
            }

            [byte[]]$out = $header + $tsBytes + $inner
            Set-ItemProperty -Path $p -Name 'Data' -Value $out -Type Binary -Force -ErrorAction Stop
            $updated = $true
        } catch {}
    }
    return $updated
}

# --- Brightness Helpers ---
function Get-BrightnessState {
    try {
        $b = Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightness -ErrorAction Stop | Select-Object -First 1
        if ($null -ne $b) {
            return @{ available = $true; value = [int]$b.CurrentBrightness }
        }
    } catch {}
    return @{ available = $false; value = 100 }
}

function Set-BrightnessValue([int]$percent) {
    if ($percent -lt 0) { $percent = 0 }
    if ($percent -gt 100) { $percent = 100 }
    try {
        $m = Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightnessMethods -ErrorAction Stop | Select-Object -First 1
        if ($null -ne $m) {
            Invoke-CimMethod -InputObject $m -MethodName WmiSetBrightness -Arguments @{ Timeout = 0; Brightness = [byte]$percent } -ErrorAction Stop | Out-Null
            return $true
        }
    } catch {}
    return $false
}

# --- Media Helpers ---
function Get-ThumbnailBase64($thumbRef) {
    if ($null -eq $thumbRef) { return $null }
    try {
        $stream = Await-WinRT ($thumbRef.OpenReadAsync()) ([Windows.Storage.Streams.IRandomAccessStreamWithContentType])
        if ($null -eq $stream) { return $null }
        $size = [uint32]$stream.Size
        if ($size -eq 0 -or $size -gt 1500000) {
            $stream.Dispose()
            return $null
        }
        $buffer = New-Object Windows.Storage.Streams.Buffer $size
        $readOp = $stream.ReadAsync($buffer, $size, [Windows.Storage.Streams.InputStreamOptions]::None)
        $filled = Await-WinRT $readOp ([Windows.Storage.Streams.IBuffer])
        if ($null -eq $filled) {
            $stream.Dispose()
            return $null
        }
        $reader = [Windows.Storage.Streams.DataReader]::FromBuffer($filled)
        $bytes = New-Object byte[] $filled.Length
        $reader.ReadBytes($bytes)
        $contentType = $stream.ContentType
        if ([string]::IsNullOrWhiteSpace($contentType)) { $contentType = 'image/png' }
        $reader.Dispose()
        $stream.Dispose()
        return "data:$contentType;base64," + [Convert]::ToBase64String($bytes)
    } catch {
        return $null
    }
}

function Resolve-MediaSession {
    $sessions = $script:MediaManager.GetSessions()
    $counts = @{}
    $selected = $null
    $script:Sources = @(foreach ($candidate in $sessions) {
        $appId = [string]$candidate.SourceAppUserModelId
        $counts[$appId]++
        $key = $appId
        if ($counts[$appId] -gt 1) { $key = "$appId #$($counts[$appId])" }
        if ($script:Source -and $key -eq $script:Source) { $selected = $candidate }
        $key
    })
    if ($selected) { return $selected }
    $script:Source = ''
    $current = $script:MediaManager.GetCurrentSession()
    if ($current) { return $current }
    if ($sessions.Count) { return $sessions[0] }
}

function Get-MediaState {
    $empty = @{
        available  = $false
        sources = @(); selected = ''
        hasSession = $false
        title      = ''
        artist     = ''
        album      = ''
        appName    = ''
        status     = 'Stopped'
        isPlaying  = $false
        positionMs = 0
        durationMs = 0
        thumbnail  = $null
        canSeek    = $false
        canNext    = $false
        canPrev    = $false
    }
    if (-not $script:WinRTAvailable -or $null -eq $script:MediaManager) {
        return $empty
    }
    try {
        $session = Resolve-MediaSession
        if ($null -eq $session) {
            $script:LastThumbKey = ''
            $script:LastThumbBase64 = $null
            $empty.available = $true
            return $empty
        }

        $props = Await-WinRT ($session.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
        $pb = $session.GetPlaybackInfo()
        $tl = $session.GetTimelineProperties()

        $title = if ($props) { [string]$props.Title } else { '' }
        $artist = if ($props) { [string]$props.Artist } else { '' }
        $album = if ($props) { [string]$props.AlbumTitle } else { '' }
        $appId = [string]$session.SourceAppUserModelId
        $appName = $appId
        if ($appId -match 'Spotify') { $appName = 'Spotify' }
        elseif ($appId -match 'Chrome') { $appName = 'Chrome' }
        elseif ($appId -match 'Edge') { $appName = 'Edge' }
        elseif ($appId -match 'Firefox') { $appName = 'Firefox' }
        elseif ($appId -match 'ZuneMusic|MediaPlayer') { $appName = 'Media Player' }
        elseif ($appId -match 'vlc') { $appName = 'VLC' }
        elseif ($appId -match 'Brave') { $appName = 'Brave' }
        elseif ($appId -match 'AppleMusic') { $appName = 'Apple Music' }
        elseif ($appId -match '!') { $appName = ($appId -split '!')[-1] }
        elseif ($appId -match '\.exe$') { $appName = $appId -replace '\.exe$', '' }

        $status = if ($pb) { [string]$pb.PlaybackStatus } else { 'Stopped' }
        $isPlaying = ($status -eq 'Playing')
        $controls = if ($pb) { $pb.Controls } else { $null }

        $durationMs = 0
        $positionMs = 0
        if ($tl) {
            $durationMs = [Math]::Max(0, [int64]($tl.EndTime - $tl.StartTime).TotalMilliseconds)
            $basePos = [int64]($tl.Position - $tl.StartTime).TotalMilliseconds
            if ($isPlaying -and $tl.LastUpdatedTime) {
                try {
                    $elapsed = ([DateTimeOffset]::UtcNow - $tl.LastUpdatedTime.ToUniversalTime()).TotalMilliseconds
                    if ($elapsed -gt 0 -and $elapsed -lt 3600000) {
                        $basePos = [int64]($basePos + $elapsed)
                    }
                } catch {}
            }
            if ($durationMs -gt 0 -and $basePos -gt $durationMs) { $basePos = $durationMs }
            $positionMs = [Math]::Max(0, $basePos)
        }

        $thumbKey = "$script:Source|$appId|$title|$artist|$album"
        if ($thumbKey -ne $script:LastThumbKey) {
            $script:LastThumbKey = $thumbKey
            if ($props -and $props.Thumbnail) {
                $script:LastThumbBase64 = Get-ThumbnailBase64 $props.Thumbnail
            } else {
                $script:LastThumbBase64 = $null
            }
        }

        return @{
            available  = $true
            sources = $script:Sources; selected = [string]$script:Source
            hasSession = $true
            title      = $title
            artist     = $artist
            album      = $album
            appName    = $appName
            status     = $status
            isPlaying  = $isPlaying
            positionMs = $positionMs
            durationMs = $durationMs
            thumbnail  = $script:LastThumbBase64
            canSeek    = [bool]($controls -and $controls.IsPlaybackPositionEnabled)
            canNext    = [bool]($controls -and $controls.IsNextEnabled)
            canPrev    = [bool]($controls -and $controls.IsPreviousEnabled)
        }
    } catch {
        $empty.available = $true
        return $empty
    }
}

function Invoke-MediaAction([string]$action, $value) {
    if (-not $script:WinRTAvailable -or $null -eq $script:MediaManager) { return $false }
    try {
        $session = Resolve-MediaSession
        if ($null -eq $session) { return $false }
        switch ($action) {
            'play'   { return [bool](Await-WinRT ($session.TryPlayAsync()) ([bool])) }
            'pause'  { return [bool](Await-WinRT ($session.TryPauseAsync()) ([bool])) }
            'toggle' { return [bool](Await-WinRT ($session.TryTogglePlayPauseAsync()) ([bool])) }
            'next'   { return [bool](Await-WinRT ($session.TrySkipNextAsync()) ([bool])) }
            'prev'   { return [bool](Await-WinRT ($session.TrySkipPreviousAsync()) ([bool])) }
            'seek'   {
                $ms = [int64]$value
                $ticks = $ms * 10000L
                return [bool](Await-WinRT ($session.TryChangePlaybackPositionAsync($ticks)) ([bool]))
            }
        }
    } catch {}
    return $false
}

# --- System Metrics ---
function Get-SystemMetrics {
    $cpu = $null
    if ($script:CpuApiAvailable) {
        $sample = [WinNotchCpu]::Sample()
        if ($sample) {
            $dIdle = [double]($sample[0] - $script:PrevCpuIdle)
            $dTotal = [double]($sample[1] - $script:PrevCpuTotal)
            if ($dTotal -gt 0) {
                $cpu = [int][Math]::Round([Math]::Max(0, [Math]::Min(100, (1.0 - ($dIdle / $dTotal)) * 100.0)))
            }
            $script:PrevCpuIdle = $sample[0]
            $script:PrevCpuTotal = $sample[1]
        }
    }

    $ramUsedGb = 0.0
    $ramTotalGb = 0.0
    $ramPct = $null
    try {
        $os = Get-CimInstance -ClassName Win32_OperatingSystem -ErrorAction Stop
        $totalKb = [double]$os.TotalVisibleMemorySize
        $freeKb = [double]$os.FreePhysicalMemory
        $usedKb = $totalKb - $freeKb
        $ramTotalGb = [Math]::Round($totalKb / 1048576.0, 1)
        $ramUsedGb = [Math]::Round($usedKb / 1048576.0, 1)
        if ($totalKb -gt 0) {
            $ramPct = [int][Math]::Round(($usedKb / $totalKb) * 100.0)
        }
    } catch {}

    $hasBattery = $false
    $batteryPct = $null
    $charging = $false
    $minutesLeft = -1
    try {
        $ps = [System.Windows.Forms.SystemInformation]::PowerStatus
        if ($ps.BatteryChargeStatus -notin @('NoSystemBattery','Unknown') -and $ps.BatteryLifePercent -ge 0 -and $ps.BatteryLifePercent -le 1) {
            $hasBattery = $true
            $batteryPct = [int][Math]::Round([Math]::Max(0, [Math]::Min(100, $ps.BatteryLifePercent * 100)))
            $charging = ($ps.BatteryChargeStatus.HasFlag([System.Windows.Forms.BatteryChargeStatus]::Charging))
            if ($ps.BatteryLifeRemaining -gt 0) {
                $minutesLeft = [int][Math]::Round($ps.BatteryLifeRemaining / 60.0)
            }
        }
    } catch {}

    $nic = $null
    $online = $false
    $netName = ''
    try {
        $online = [System.Net.NetworkInformation.NetworkInterface]::GetIsNetworkAvailable()
        if ($online) {
            $nic = [System.Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces() |
                Where-Object {
                    $_.OperationalStatus -eq 'Up' -and
                    $_.NetworkInterfaceType -ne 'Loopback' -and
                    $_.NetworkInterfaceType -ne 'Tunnel'
                } | Select-Object -First 1
            if ($nic) {
                $netName = if ($nic.NetworkInterfaceType -eq 'Wireless80211') { 'Wi-Fi' } else { 'Ethernet' }
            }
        }
    } catch {}

    $diskPct = $null
    $freeGb = $null
    try {
        $disk = [IO.DriveInfo]::new($env:SystemDrive)
        $freeGb = [Math]::Round($disk.AvailableFreeSpace / 1GB, 1)
        $diskPct = [Math]::Round(100 * (1 - $disk.TotalFreeSpace / $disk.TotalSize))
    } catch {}
    $rx = $null
    $tx = $null
    try {
        if ($nic) {
            $stats = $nic.GetIPStatistics()
            $now = [Diagnostics.Stopwatch]::GetTimestamp()
            $prev = $script:NetworkSample
            $script:NetworkSample = @{id=$nic.Id; time=$now; rx=$stats.BytesReceived; tx=$stats.BytesSent}
            if ($prev -and $prev.id -eq $nic.Id) {
                $seconds = ($now - $prev.time) / [Diagnostics.Stopwatch]::Frequency
                if ($seconds -gt 0 -and $stats.BytesReceived -ge $prev.rx -and $stats.BytesSent -ge $prev.tx) {
                    $rx = [Math]::Round(($stats.BytesReceived - $prev.rx) / $seconds)
                    $tx = [Math]::Round(($stats.BytesSent - $prev.tx) / $seconds)
                }
            }
            $netName = $nic.Name
        } else { $script:NetworkSample = $null }
    } catch {}
    $cpuTemp = $null
    $gpu = $null
    $temp = $null
    if ($req.detail) {
        try {
            $engines = Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine -ErrorAction Stop |
                Group-Object { $_.Name -replace '^pid_\d+_', '' } |
                ForEach-Object { ($_.Group | Measure-Object UtilizationPercentage -Sum).Sum }
            if ($null -ne $engines) { $gpu = [Math]::Min(100.0,[double](($engines | Measure-Object -Maximum).Maximum)) }
        } catch {}
        try {
            $sensors = Get-CimInstance -Namespace root/LibreHardwareMonitor -ClassName Sensor -ErrorAction Stop
            $cpuSensor = $sensors | Where-Object { $_.SensorType -eq 'Temperature' -and $_.Name -in @('CPU Package','Core Average','Core (Tctl/Tdie)') } | Select-Object -First 1
            if ($null -ne $cpuSensor.Value) { $cpuTemp = [Math]::Round($cpuSensor.Value,1) }
            $sensor = $sensors |
                Where-Object { $_.SensorType -eq 'Temperature' -and $_.Name -eq 'GPU Core' } | Select-Object -First 1
            if ($null -ne $sensor.Value) { $temp = [Math]::Round($sensor.Value,1) }
        } catch {}
    }
    if ($req.detail -and $hasBattery -and (!$script:nextBatteryHealth -or (Get-Date) -gt $script:nextBatteryHealth)) {
        $script:nextBatteryHealth = (Get-Date).AddMinutes(15)
        $script:batteryHealth = $null
        try {
            $design = Get-CimInstance -Namespace root/wmi -ClassName BatteryStaticData -ErrorAction Stop | Select-Object -First 1
            $full = Get-CimInstance -Namespace root/wmi -ClassName BatteryFullChargedCapacity -ErrorAction Stop | Where-Object InstanceName -eq $design.InstanceName | Select-Object -First 1
            if ($design.DesignedCapacity -gt 0 -and $full.FullChargedCapacity -gt 0) {
                $script:batteryHealth = [Math]::Round(100.0 * $full.FullChargedCapacity / $design.DesignedCapacity)
            }
        } catch {}
    }
    $jobs = @()
    if ($req.watchJobs) {
        $jobs = @(Get-Process -Name msbuild,ninja,cmake -ErrorAction SilentlyContinue |
            ForEach-Object { @{id=$_.Id; name=$_.ProcessName} })
        if (Test-Path 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Installer\InProgress') {
            $jobs += @{id='msi';name='Windows Installer';type='install'}
        }
        try {
            $jobs += @(Get-BitsTransfer -ErrorAction Stop | Where-Object { $_.JobState -in @('Transferring','Connecting','Suspended','Queued','Error','TransientError') } |
                ForEach-Object {
                    $pct = $null
                    if ($_.BytesTotal -gt 0 -and $_.BytesTotal -lt [Int64]::MaxValue) {
                        $pct = [Math]::Round(100.0 * $_.BytesTransferred / $_.BytesTotal,1)
                    }
                    @{id=$_.JobId.ToString(); name=$_.DisplayName; type=$_.TransferType.ToString().ToLowerInvariant(); progress=$pct; state=$_.JobState.ToString()}
                })
        } catch {}
    }
    return @{
        diskPct = $diskPct; freeGb = $freeGb; gpu = $gpu; gpuTemp = $temp; cpuTemp = $cpuTemp; health = $script:batteryHealth
        rx = $rx; tx = $tx; jobs = $jobs
        cpu         = $cpu
        ramPct      = $ramPct
        ramUsedGb   = $ramUsedGb
        ramTotalGb  = $ramTotalGb
        hasBattery  = $hasBattery
        batteryPct  = $batteryPct
        charging    = $charging
        minutesLeft = $minutesLeft
        online      = $online
        netName     = $netName
    }
}

# --- Foreground App Info (for Application-Specific Live Activities) ---
function Get-ForegroundAppInfo {
    try {
        if (-not $script:AudioAvailable) { return $null }
        $hwnd = [WinNotchAudio]::GetForegroundWindow()
        if ($hwnd -eq [IntPtr]::Zero) { return $null }

        $sb = New-Object System.Text.StringBuilder 256
        [WinNotchAudio]::GetWindowText($hwnd, $sb, 256) | Out-Null
        $title = $sb.ToString().Trim()

        [uint32]$procId = 0
        [WinNotchAudio]::GetWindowThreadProcessId($hwnd, [ref]$procId) | Out-Null
        if ($procId -eq 0) { return $null }

        $proc = Get-Process -Id $procId -ErrorAction Stop
        $pName = [string]$proc.ProcessName
        # Skip WinNotch itself and shell chrome
        if ($pName -in @('electron', 'win-notch', 'ShellExperienceHost', 'SearchHost', 'StartMenuExperienceHost')) {
            return $null
        }

        $label = $pName
        switch -Regex ($pName) {
            '^Code$'                 { $label = 'VS Code' }
            '^chrome$'               { $label = 'Chrome' }
            '^msedge$'               { $label = 'Edge' }
            '^firefox$'              { $label = 'Firefox' }
            '^brave$'                { $label = 'Brave' }
            '^Spotify$'              { $label = 'Spotify' }
            '^Discord$'              { $label = 'Discord' }
            '^ms-teams|Teams$'       { $label = 'Teams' }
            '^Zoom$'                 { $label = 'Zoom' }
            '^vlc$'                  { $label = 'VLC' }
            '^WindowsTerminal$'      { $label = 'Terminal' }
            '^powershell|pwsh$'      { $label = 'PowerShell' }
            '^explorer$'             { $label = 'Explorer' }
            '^Notion$'               { $label = 'Notion' }
            '^Obsidian$'             { $label = 'Obsidian' }
            '^figma_agent|Figma$'    { $label = 'Figma' }
            '^WINWORD$'              { $label = 'Word' }
            '^EXCEL$'                { $label = 'Excel' }
            '^POWERPNT$'             { $label = 'PowerPoint' }
        }

        return @{
            processName = $pName
            appLabel    = $label
            title       = $title
        }
    } catch {
        return $null
    }
}

# --- Safe Utility Actions (NO external Windows Settings redirects!) ---
function Invoke-QuickAction([string]$name) {
    try {
        switch ($name) {
            'lock'        { if ($script:AudioAvailable) { [WinNotchAudio]::LockWorkStation() | Out-Null }; return $true }
            'snip'        { Start-Process 'ms-screenclip:'; return $true }
            'taskmgr'     { Start-Process 'taskmgr.exe'; return $true }
            'calculator'  { Start-Process 'calc.exe'; return $true }
            'notepad'     { Start-Process 'notepad.exe'; return $true }
            'explorer'    { Start-Process 'explorer.exe'; return $true }
            'recycle_bin' { Start-Process 'shell:RecycleBinFolder'; return $true }
            'sleep'       {
                [System.Windows.Forms.Application]::SetSuspendState('Suspend', $false, $false) | Out-Null
                return $true
            }
        }
    } catch {}
    return $false
}

try {
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class IslandWindows {
    [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
    [StructLayout(LayoutKind.Sequential)] private struct Rect { public int x,y,right,bottom; }
    [DllImport("user32.dll")] private static extern bool GetWindowRect(IntPtr h,out Rect rect);
    public static int[] Bounds(IntPtr h) {
        Rect r;
        if(IsIconic(h) || !GetWindowRect(h,out r)) return null;
        return new int[]{r.x,r.y,r.right-r.x,r.bottom-r.y};
    }
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr h,int mode);
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
    private delegate bool Callback(IntPtr h, IntPtr context);
    [DllImport("user32.dll")] private static extern bool EnumWindows(Callback cb, IntPtr context);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] private static extern int GetWindowText(IntPtr h,System.Text.StringBuilder text,int max);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr h,out uint owner);
    [DllImport("user32.dll")] private static extern int GetWindowLong(IntPtr h,int index);
    [DllImport("dwmapi.dll")] private static extern int DwmGetWindowAttribute(IntPtr h,int key,out int value,int size);
    public static uint Owner(IntPtr h) {
        uint owner;
        GetWindowThreadProcessId(h,out owner);
        return owner;
    }
    public static string Title(IntPtr h) {
        var buffer = new System.Text.StringBuilder(512);
        GetWindowText(h,buffer,buffer.Capacity);
        return buffer.ToString();
    }
    public static IntPtr[] List(uint self) {
        var handles = new System.Collections.Generic.List<IntPtr>();
        EnumWindows(delegate(IntPtr h, IntPtr ctx) {
            int cloaked;
            if (!IsWindowVisible(h) || Owner(h)==self || (GetWindowLong(h,-20) & 0x80)!=0) return true;
            if (DwmGetWindowAttribute(h,14,out cloaked,4)==0 && cloaked!=0) return true;
            if (Title(h).Length>0) handles.Add(h);
            return true;
        },IntPtr.Zero);
        return handles.ToArray();
    }

    [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h,IntPtr after,int x,int y,int width,int height,int flags);
}
'@ -ErrorAction Stop
} catch {}

try { [IslandWindows]::SetThreadDpiAwarenessContext([IntPtr]::new(-4)) | Out-Null } catch {}

function List-Windows {
    $fg = [IslandWindows]::GetForegroundWindow()
    foreach ($h in [IslandWindows]::List($req.ownPid)) {
        @{id=$h.ToString();bounds=[IslandWindows]::Bounds($h);owner=[IslandWindows]::Owner($h);title=[IslandWindows]::Title($h);active=($fg -eq $h)}
    }
}

function Set-DesktopWindow {
    $h = [IntPtr]::new([long]$req.handle)
    if ([IslandWindows]::Owner($h) -ne $req.owner -or ![IslandWindows]::IsWindowVisible($h)) { return $false }
    switch ($req.action) {
        'switch' {
            if ([IslandWindows]::IsIconic($h)) { [IslandWindows]::ShowWindowAsync($h,9) | Out-Null }
            return [IslandWindows]::SetForegroundWindow($h)
        }
        'minimize' { return [IslandWindows]::ShowWindowAsync($h,6) }
        'maximize' { return [IslandWindows]::ShowWindowAsync($h,3) }
    }
    $area = [Windows.Forms.Screen]::FromHandle($h).WorkingArea
    if ($null -ne $req.monitor) {
        $screens = [Windows.Forms.Screen]::AllScreens
        if ($req.monitor -ge $screens.Length) { return $false }
        $area=$screens[$req.monitor].WorkingArea
    }
    $half = [int]($area.Width/2)
    switch ($req.action) {
        'left' { $b = @($area.X,$area.Y,$half,$area.Height) }
        'right' { $b = @(($area.X+$half),$area.Y,($area.Width-$half),$area.Height) }
        'center' { $b = @(($area.X+$half/2),($area.Y+$area.Height/8),$half,($area.Height*0.75)) }
        'resize' { $b = $req.bounds }
        default { return $false }
    }
    $rect = [Drawing.Rectangle]::new($b[0],$b[1],$b[2],$b[3])
    if (!([Windows.Forms.Screen]::AllScreens | Where-Object { $_.WorkingArea.IntersectsWith($rect) })) { return $false }
    [IslandWindows]::ShowWindowAsync($h,9) | Out-Null
    return [IslandWindows]::SetWindowPos($h,[IntPtr]::Zero,$b[0],$b[1],$b[2],$b[3],0x4014)
}

function Read-Notifications([bool]$request) {
    try {
        $listener = [Windows.UI.Notifications.Management.UserNotificationListener, Windows.UI.Notifications, ContentType=WindowsRuntime]::Current
        $status = $listener.GetAccessStatus()
        if ($request -and $status.ToString() -eq 'Unspecified') {
            $accessType = [Windows.UI.Notifications.Management.UserNotificationListenerAccessStatus, Windows.UI.Notifications, ContentType=WindowsRuntime]
            $status = Await-WinRT ($listener.RequestAccessAsync()) $accessType
        }
        if ($status.ToString() -ne 'Allowed') { return @{status=$status.ToString()} }
        $null = [Windows.UI.Notifications.NotificationKinds, Windows.UI.Notifications, ContentType=WindowsRuntime]
        $null = [Windows.UI.Notifications.UserNotification, Windows.UI.Notifications, ContentType=WindowsRuntime]
        $task = $listener.GetNotificationsAsync([Windows.UI.Notifications.NotificationKinds]::Toast)
        $list = Await-WinRT $task ([System.Collections.Generic.IReadOnlyList[Windows.UI.Notifications.UserNotification]]) -KeepCollection
        if ($null -eq $list) { return @{status='Read timed out'} }
        $items = @(foreach ($item in $list) {
            $binding = $item.Notification.Visual.GetBinding('ToastGeneric')
            if (!$binding) { continue }
            $text = @($binding.GetTextElements() | ForEach-Object { $_.Text })
            $appName = $item.AppInfo.DisplayInfo.DisplayName
            if ($text.Count -and $appName -notmatch '^WinNotch') {
                @{id="windows:$($item.Id):$($item.CreationTime.Ticks)"; appName=$appName
                  title=$text[0]; body=($text | Select-Object -Skip 1) -join ' '; groupKey=$item.AppInfo.AppUserModelId }
            }
        })
        return @{status='Allowed';items=$items}
    } catch { return @{status='Unavailable: Windows requires an authorized notification listener host'} }
}

function Send-Json($obj) {
    $json = $obj | ConvertTo-Json -Compress -Depth 6
    [Console]::Out.WriteLine($json)
    [Console]::Out.Flush()
}

# Signal ready
Send-Json @{
    type       = 'ready'
    audio      = $script:AudioAvailable
    media      = $script:WinRTAvailable
    radios     = $script:RadiosAvailable
    brightness = (Get-BrightnessState)
    toggles    = (Get-QuickToggleStates)
}

# Main stdin command loop
$running = $true
while ($running) {
    $line = [Console]::In.ReadLine()
    if ($null -eq $line) { break }
    $trimmed = $line.Trim()
    if ($trimmed.Length -eq 0) { continue }

    $req = $null
    try {
        $req = $trimmed | ConvertFrom-Json
    } catch {
        continue
    }

    $id = $req.id
    $cmd = [string]$req.cmd

    switch ($cmd) {
        'audio.peak' {
            $peak=0
            if ($script:AudioAvailable) { $peak=[WinNotchAudio]::Peak() }
            Send-Json @{id=$id;peak=$peak}
        }
        'windows.list' {
            try { Send-Json @{id=$id; windows=@(List-Windows);monitors=@([Windows.Forms.Screen]::AllScreens | ForEach-Object { $_.DeviceName })} } catch { Send-Json @{id=$id;ok=$false} }
        }
        'windows.act' {
            try { Send-Json @{id=$id;ok=(Set-DesktopWindow)} } catch { Send-Json @{id=$id;ok=$false} }
        }
        'notifications' {
            Send-Json @{id=$id; result=(Read-Notifications ([bool]$req.request))}
        }
        'poll' {
            $includeMetrics = [bool]$req.includeMetrics
            $includeBrightness = [bool]$req.includeBrightness
            $includeToggles = [bool]$req.includeToggles
            $includeApp = [bool]$req.includeApp
            $resp = @{
                id    = $id
                ok    = $true
                audio = Get-AudioState
                media = Get-MediaState
            }
            if ($includeBrightness) { $resp.brightness = Get-BrightnessState }
            if ($includeMetrics) { $resp.system = Get-SystemMetrics }
            if ($includeToggles) { $resp.toggles = Get-QuickToggleStates }
            if ($script:AudioAvailable) { try { $resp.fullscreen = [WinNotchAudio]::Fullscreen() } catch {} }
            if ($includeApp) {
                $fg = Get-ForegroundAppInfo
                if ($fg) { $resp.activeApp = $fg }
            }
            Send-Json $resp
        }
        'volume.set' {
            if ($script:AudioAvailable) {
                [WinNotchAudio]::SetVolume([int]$req.value)
            }
            Send-Json @{ id = $id; ok = $true; audio = Get-AudioState }
        }
        'volume.mute' {
            if ($script:AudioAvailable) {
                $target = if ($null -ne $req.muted) { [bool]$req.muted } else { -not [WinNotchAudio]::GetMute() }
                [WinNotchAudio]::SetMute($target)
            }
            Send-Json @{ id = $id; ok = $true; audio = Get-AudioState }
        }
        'audio.setDevice' {
            $ok = $false
            if ($script:AudioAvailable -and $req.deviceId) {
                $ok = [WinNotchAudio]::SetDefaultOutputDevice([string]$req.deviceId)
            }
            Start-Sleep -Milliseconds 120
            Send-Json @{ id = $id; ok = $ok; audio = Get-AudioState }
        }
        'brightness.set' {
            $ok = Set-BrightnessValue ([int]$req.value)
            Send-Json @{ id = $id; ok = $ok; brightness = Get-BrightnessState }
        }
        'toggle.set' {
            $name = [string]$req.name
            $val = [bool]$req.value
            $ok = $false
            switch ($name) {
                'wifi'       { $ok = Set-SingleRadio 'wifi' $val; Start-Sleep -Milliseconds 180 }
                'bluetooth'  { $ok = Set-SingleRadio 'bluetooth' $val; Start-Sleep -Milliseconds 180 }
                'airplane'   { $ok = Set-AirplaneMode $val; Start-Sleep -Milliseconds 220 }
                'dnd'        { $ok = Set-DndState $val }
                'nightLight' { $ok = Set-NightLightState $val }
            }
            Send-Json @{ id = $id; ok = $ok; toggles = (Get-QuickToggleStates) }
        }
        'toggles.get' {
            Send-Json @{ id = $id; ok = $true; toggles = (Get-QuickToggleStates) }
        }
        'media.select' {
            $script:Source = [string]$req.source
            Send-Json @{id=$id; ok=$true; media=Get-MediaState}
        }
        'media.action' {
            $ok = Invoke-MediaAction ([string]$req.action) $req.value
            Start-Sleep -Milliseconds 90
            Send-Json @{ id = $id; ok = $ok; media = Get-MediaState }
        }
        'system.metrics' {
            Send-Json @{
                id         = $id
                ok         = $true
                system     = Get-SystemMetrics
                brightness = Get-BrightnessState
                toggles    = Get-QuickToggleStates
                audio      = Get-AudioState
            }
        }
        'action' {
            $ok = Invoke-QuickAction ([string]$req.name)
            Send-Json @{ id = $id; ok = $ok }
        }
        'ping' {
            Send-Json @{ id = $id; ok = $true; pong = $true }
        }
        'exit' {
            Send-Json @{ id = $id; ok = $true }
            $running = $false
        }
        default {
            Send-Json @{ id = $id; ok = $false; error = "Unknown command: $cmd" }
        }
    }
}
