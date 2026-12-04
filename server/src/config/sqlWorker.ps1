param(
    [Parameter(Mandatory=$true)][string]$ConnectionString
)

$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = New-Object System.Text.UTF8Encoding($false)
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
Add-Type -AssemblyName System.Data

$conn = New-Object System.Data.SqlClient.SqlConnection($ConnectionString)
$conn.Open()
$activeTx = $null

function Convert-ReaderRows {
    param($reader)
    $rows = New-Object System.Collections.ArrayList
    while ($reader.Read()) {
        $obj = [ordered]@{}
        for ($i = 0; $i -lt $reader.FieldCount; $i++) {
            $col = $reader.GetName($i)
            if (-not $col) { $col = "col_$i" }
            if ($reader.IsDBNull($i)) {
                $obj[$col] = $null
            } else {
                $val = $reader.GetValue($i)
                if ($val -is [DateTime]) {
                    $obj[$col] = $val.ToString("yyyy-MM-ddTHH:mm:ss.fff")
                } elseif ($val -is [Guid]) {
                    $obj[$col] = $val.ToString()
                } elseif ($val -is [byte[]]) {
                    $obj[$col] = [Convert]::ToBase64String($val)
                } else {
                    $obj[$col] = $val
                }
            }
        }
        [void]$rows.Add($obj)
    }
    return ,($rows.ToArray())
}

function Add-SqlParameters {
    param($cmd, $paramsObj)
    if ($null -eq $paramsObj) { return }
    foreach ($prop in $paramsObj.PSObject.Properties) {
        $pName = "@" + $prop.Name.TrimStart('@')
        $pVal = $prop.Value
        $param = $cmd.CreateParameter()
        $param.ParameterName = $pName
        if ($null -eq $pVal) {
            $param.Value = [DBNull]::Value
        } elseif ($pVal -is [bool]) {
            $param.SqlDbType = [System.Data.SqlDbType]::Bit
            $param.Value = $pVal
        } elseif ($pVal -is [int] -or $pVal -is [long]) {
            $param.Value = $pVal
        } elseif ($pVal -is [double] -or $pVal -is [decimal]) {
            $param.Value = $pVal
        } else {
            $param.SqlDbType = [System.Data.SqlDbType]::NVarChar
            $param.Size = -1
            $param.Value = [string]$pVal
        }
        [void]$cmd.Parameters.Add($param)
    }
}

while ($true) {
    $line = [Console]::In.ReadLine()
    if ($null -eq $line) { break }
    if ([string]::IsNullOrWhiteSpace($line)) { continue }

    $req = $null
    $resp = [ordered]@{ id = $null; ok = $false; recordset = @(); recordsets = @(); rowsAffected = 0; error = $null }

    try {
        $req = $line | ConvertFrom-Json
        $resp.id = $req.id

        if ($conn.State -ne [System.Data.ConnectionState]::Open) {
            $conn.Open()
        }

        switch ($req.op) {
            'ping' {
                $resp.ok = $true
            }
            'begin' {
                if ($null -ne $activeTx) {
                    $activeTx.Rollback()
                    $activeTx.Dispose()
                    $activeTx = $null
                }
                $activeTx = $conn.BeginTransaction()
                $resp.ok = $true
            }
            'commit' {
                if ($null -ne $activeTx) {
                    $activeTx.Commit()
                    $activeTx.Dispose()
                    $activeTx = $null
                }
                $resp.ok = $true
            }
            'rollback' {
                if ($null -ne $activeTx) {
                    $activeTx.Rollback()
                    $activeTx.Dispose()
                    $activeTx = $null
                }
                $resp.ok = $true
            }
            'query' {
                $cmd = $conn.CreateCommand()
                if ($null -ne $activeTx) {
                    $cmd.Transaction = $activeTx
                }
                $cmd.CommandText = [string]$req.sql
                $cmd.CommandTimeout = 30
                Add-SqlParameters -cmd $cmd -paramsObj $req.params

                $reader = $cmd.ExecuteReader()
                $allSets = New-Object System.Collections.ArrayList
                do {
                    if ($reader.FieldCount -gt 0) {
                        $rows = Convert-ReaderRows -reader $reader
                        [void]$allSets.Add($rows)
                    }
                } while ($reader.NextResult())

                $affected = $reader.RecordsAffected
                $reader.Close()
                $cmd.Dispose()

                $resp.ok = $true
                $resp.rowsAffected = $affected
                $resp.recordsets = $allSets.ToArray()
                if ($allSets.Count -gt 0 -and $null -ne $allSets[0]) {
                    $resp.recordset = $allSets[0]
                } else {
                    $resp.recordset = @()
                }
            }
            default {
                throw "Unknown operation: $($req.op)"
            }
        }
    } catch {
        $resp.ok = $false
        $resp.error = $_.Exception.Message
    }

    $jsonOut = $resp | ConvertTo-Json -Depth 12 -Compress
    [Console]::Out.WriteLine($jsonOut)
    [Console]::Out.Flush()
}

if ($null -ne $activeTx) { $activeTx.Dispose() }
if ($null -ne $conn) { $conn.Close(); $conn.Dispose() }
