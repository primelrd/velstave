# A spoken reference with known word times, for lyric-timing tests: Windows' own
# speech synthesiser reports where each word starts in the audio it writes.
# Lines are separated by short pauses, and every third line by a long one (an
# instrumental-break stand-in); one line repeats. Writes a 16 kHz mono WAV and a
# JSON list of { w, t } (word, start in seconds).
param(
  [Parameter(Mandatory = $true)][string]$Out,
  [Parameter(Mandatory = $true)][string]$Json,
  [string]$Voice = "",
  [int]$Rate = 0,
  [string]$TextFile = ""
)
Add-Type -AssemblyName System.Speech
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
if ($Voice) { $s.SelectVoice($Voice) }
$s.Rate = $Rate
$fmt = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)
$s.SetOutputToWaveFile($Out, $fmt)
$words = New-Object System.Collections.ArrayList
$s.add_SpeakProgress({ param($sender, $e) [void]$words.Add(@{ w = $e.Text; t = $e.AudioPosition.TotalSeconds }) })
$lines = if ($TextFile) { Get-Content -Encoding utf8 $TextFile | Where-Object { $_.Trim() } } else { @("Velstave test line one.") }
$ssml = '<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="en-US">'
$i = 0
foreach ($p in $lines) {
  $ssml += "<s>$([System.Security.SecurityElement]::Escape($p))</s>"
  $i++
  if ($i % 3 -eq 0) { $ssml += '<break time="5000ms"/>' } else { $ssml += '<break time="1000ms"/>' }
}
$ssml += '</speak>'
$s.SpeakSsml($ssml)
$s.Dispose()
$words | ConvertTo-Json -Compress | Set-Content -Encoding utf8 $Json
