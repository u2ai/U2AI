# The temp of the house: the RAM disk, when the machine has one. The disk of the
# system is not touched, so a run does not spoil the SSD.
if (Test-Path 'R:\Temp') { $env:TEMP = 'R:\Temp'; $env:TMP = 'R:\Temp' }
$ai = Join-Path $PSScriptRoot 'ai.js'
try {
  if ($MyInvocation.ExpectingInput) { $input | & node $ai @args } else { & node $ai @args }
} catch {
  Write-Error $_
  exit 1
}
exit $LASTEXITCODE
