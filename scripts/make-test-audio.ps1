# Generates samples/sync-meeting.m4a: a short two-voice meeting using Windows text-to-speech.
# The script deliberately says "Ryan" while the attendee list says "Rayaan Syed", to exercise
# Minutely's attendee name resolution end to end.
param([string]$Out = "$PSScriptRoot\..\samples\sync-meeting")

Add-Type -AssemblyName System.Speech
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
$voices = $s.GetInstalledVoices() | ForEach-Object { $_.VoiceInfo.Name }
$a = ($voices | Where-Object { $_ -match 'David' } | Select-Object -First 1); if (-not $a) { $a = $voices[0] }
$b = ($voices | Where-Object { $_ -match 'Zira' } | Select-Object -First 1); if (-not $b) { $b = $voices[-1] }

$lines = @(
  @($a, "Okay everyone, let's get started with the weekly project sync. Thanks for joining, Mustafa. The first item is the launch date."),
  @($b, "We agreed to go with March fourteenth for the launch. Ryan, can you update the project timeline by Friday?"),
  @($a, "Sure. I will update the timeline by Friday and share it with the team."),
  @($b, "Great. We also need someone to prepare the user testing survey."),
  @($a, "Mustafa, could you prepare the survey before next Monday?"),
  @($b, "Yes, I'll have the survey ready by next Monday. We also decided to drop the dark mode feature for this release."),
  @($a, "Perfect. Last thing, Ryan will book the demo room for the client presentation. Thanks everyone.")
)

$wav = "$Out.wav"
$s.SetOutputToWaveFile($wav)
foreach ($l in $lines) { $s.SelectVoice($l[0]); $s.Speak($l[1]); Start-Sleep -Milliseconds 100 }
$s.Dispose()
ffmpeg -y -loglevel error -i $wav -c:a aac -b:a 64k "$Out.m4a"
Remove-Item $wav
Write-Output "wrote $Out.m4a (voices: $a / $b)"
