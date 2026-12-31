# One utterance per explicitly authorized activation, using Windows' default input.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
try {
    Add-Type -AssemblyName System.Speech
    $engine = [System.Speech.Recognition.SpeechRecognitionEngine]::new()
    $engine.LoadGrammar([System.Speech.Recognition.DictationGrammar]::new())
    $engine.SetInputToDefaultAudioDevice()
    $engine.EndSilenceTimeout = [TimeSpan]::FromMilliseconds(900)
    $engine.BabbleTimeout = [TimeSpan]::FromSeconds(8)
    $engine.InitialSilenceTimeout = [TimeSpan]::FromSeconds(8)
    $subscription = Register-ObjectEvent -InputObject $engine -EventName RecognizeCompleted -SourceIdentifier OnePhrase
    $engine.RecognizeAsync([System.Speech.Recognition.RecognizeMode]::Single)
    $until = [DateTime]::UtcNow.AddSeconds(25)
    while ([DateTime]::UtcNow -lt $until) {
        $done = Get-Event -SourceIdentifier OnePhrase -ErrorAction SilentlyContinue
        if ($done) {
            if ($done.SourceEventArgs.Result) {
                [Console]::WriteLine((@{text=$done.SourceEventArgs.Result.Text} | ConvertTo-Json -Compress))
            }
            break
        }
        [Console]::WriteLine((@{level=$engine.AudioLevel} | ConvertTo-Json -Compress))
        Start-Sleep -Milliseconds 100
    }
} catch { exit 1 }
finally {
    if ($engine) { $engine.Dispose() }
}
