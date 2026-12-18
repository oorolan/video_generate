Add-Type -AssemblyName System.Drawing

$srcPath = "C:\Users\user\.gemini\antigravity\brain\6217fb1f-d484-4bec-b73f-08dc6154ce88\scratch\review\alex_sheet.jpg"
$outDir = "C:\Users\user\.gemini\antigravity\scratch\video_generate\packages\remotion\public\anime\alex"
New-Item -ItemType Directory -Force -Path $outDir | Out-Null

$srcBmp = [System.Drawing.Bitmap]::FromFile($srcPath)

function IsBgPixel([System.Drawing.Color]$c) {
  $max = [Math]::Max([int]$c.R, [Math]::Max([int]$c.G, [int]$c.B))
  $min = [Math]::Min([int]$c.R, [Math]::Min([int]$c.G, [int]$c.B))
  return ($c.R -ge 206 -and $c.G -ge 210 -and $c.B -ge 216 -and ($max - $min) -le 30)
}

function Extract-Sprite([string]$name, [int]$x, [int]$y, [int]$w, [int]$h, [int[]]$extraSeeds, [bool]$stripTopBorder = $false) {
  $crop = New-Object System.Drawing.Bitmap($w, $h, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($crop)
  $g.DrawImage($srcBmp, (New-Object System.Drawing.Rectangle(0, 0, $w, $h)), (New-Object System.Drawing.Rectangle($x, $y, $w, $h)), [System.Drawing.GraphicsUnit]::Pixel)
  $g.Dispose()

  $total = $w * $h
  $visited = New-Object 'bool[]' $total
  $isTrans = New-Object 'bool[]' $total
  $q = New-Object 'System.Collections.Generic.Queue[int]'

  if ($stripTopBorder) {
    for ($py = 0; $py -lt [Math]::Min(10, $h); $py++) {
      for ($px = 0; $px -lt $w; $px++) {
        $crop.SetPixel($px, $py, [System.Drawing.Color]::FromArgb(255, 255, 255, 255))
      }
    }
  }

  for ($ix = 0; $ix -lt $w; $ix++) {
    $q.Enqueue($ix); $visited[$ix] = $true
    $bIdx = ($h - 1) * $w + $ix
    $q.Enqueue($bIdx); $visited[$bIdx] = $true
  }
  for ($iy = 1; $iy -lt ($h - 1); $iy++) {
    $lIdx = $iy * $w
    $rIdx = $lIdx + ($w - 1)
    $q.Enqueue($lIdx); $visited[$lIdx] = $true
    $q.Enqueue($rIdx); $visited[$rIdx] = $true
  }

  for ($k = 0; $k -lt $extraSeeds.Length; $k += 2) {
    $sx = [Math]::Min($w - 1, [Math]::Max(0, [int]($w * $extraSeeds[$k] / 100)))
    $sy = [Math]::Min($h - 1, [Math]::Max(0, [int]($h * $extraSeeds[$k + 1] / 100)))
    $sIdx = $sy * $w + $sx
    if (-not $visited[$sIdx]) {
      $visited[$sIdx] = $true
      $q.Enqueue($sIdx)
    }
  }

  while ($q.Count -gt 0) {
    $idx = $q.Dequeue()
    $px = $idx % $w
    $py = [int][Math]::Floor($idx / $w)
    $col = $crop.GetPixel($px, $py)

    $isShadow = ($py -ge ($h - 28) -and $col.R -ge 162 -and $col.G -ge 168 -and $col.B -ge 180 -and ([Math]::Abs([int]$col.B - [int]$col.R) -le 42))
    if ((IsBgPixel $col) -or $isShadow) {
      $isTrans[$idx] = $true
      $crop.SetPixel($px, $py, [System.Drawing.Color]::FromArgb(0, 0, 0, 0))

      foreach ($d in @(@(1,0), @(-1,0), @(0,1), @(0,-1))) {
        $nx = $px + $d[0]
        $ny = $py + $d[1]
        if ($nx -ge 0 -and $nx -lt $w -and $ny -ge 0 -and $ny -lt $h) {
          $nIdx = $ny * $w + $nx
          if (-not $visited[$nIdx]) {
            $visited[$nIdx] = $true
            $q.Enqueue($nIdx)
          }
        }
      }
    }
  }

  # Keep only main connected opaque component(s) >= 80 pixels (removes stray specks/motion marks)
  $compVisited = New-Object 'bool[]' $total
  for ($i = 0; $i -lt $total; $i++) {
    if ($isTrans[$i] -or $compVisited[$i]) { continue }
    $comp = New-Object 'System.Collections.Generic.List[int]'
    $cq = New-Object 'System.Collections.Generic.Queue[int]'
    $compVisited[$i] = $true
    $cq.Enqueue($i)
    while ($cq.Count -gt 0) {
      $cur = $cq.Dequeue()
      $comp.Add($cur)
      $cx = $cur % $w
      $cy = [int][Math]::Floor($cur / $w)
      foreach ($d in @(@(1,0), @(-1,0), @(0,1), @(0,-1), @(1,1), @(-1,-1), @(1,-1), @(-1,1))) {
        $nx = $cx + $d[0]
        $ny = $cy + $d[1]
        if ($nx -ge 0 -and $nx -lt $w -and $ny -ge 0 -and $ny -lt $h) {
          $nIdx = $ny * $w + $nx
          if (-not $isTrans[$nIdx] -and -not $compVisited[$nIdx]) {
            $compVisited[$nIdx] = $true
            $cq.Enqueue($nIdx)
          }
        }
      }
    }
    if ($comp.Count -lt 120) {
      foreach ($pIdx in $comp) {
        $isTrans[$pIdx] = $true
        $crop.SetPixel(($pIdx % $w), ([int][Math]::Floor($pIdx / $w)), [System.Drawing.Color]::FromArgb(0, 0, 0, 0))
      }
    }
  }

  # Gentle 1px edge de-fringing for pixels touching transparency
  for ($py = 1; $py -lt ($h - 1); $py++) {
    for ($px = 1; $px -lt ($w - 1); $px++) {
      $cIdx = $py * $w + $px
      if ($isTrans[$cIdx]) { continue }
      $col = $crop.GetPixel($px, $py)
      $lum = (0.299 * $col.R + 0.587 * $col.G + 0.114 * $col.B)
      if ($lum -gt 188) {
        $tL = $isTrans[$cIdx - 1]
        $tR = $isTrans[$cIdx + 1]
        $tU = $isTrans[$cIdx - $w]
        $tD = $isTrans[$cIdx + $w]
        if ($tL -or $tR -or $tU -or $tD) {
          $newAlpha = [int][Math]::Max(20, [Math]::Min(255, (248 - $lum) * 3.4))
          $crop.SetPixel($px, $py, [System.Drawing.Color]::FromArgb($newAlpha, $col.R, $col.G, $col.B))
        }
      }
    }
  }

  # Tightly trim transparent padding
  $minX = $w; $minY = $h; $maxX = 0; $maxY = 0
  for ($py = 0; $py -lt $h; $py++) {
    for ($px = 0; $px -lt $w; $px++) {
      if (-not $isTrans[$py * $w + $px]) {
        if ($px -lt $minX) { $minX = $px }
        if ($px -gt $maxX) { $maxX = $px }
        if ($py -lt $minY) { $minY = $py }
        if ($py -gt $maxY) { $maxY = $py }
      }
    }
  }
  $trimW = [Math]::Max(1, $maxX - $minX + 1)
  $trimH = [Math]::Max(1, $maxY - $minY + 1)

  # Upscale 2.5x with HighQualityBicubic
  $upW = [int][Math]::Round($trimW * 2.5)
  $upH = [int][Math]::Round($trimH * 2.5)
  $up = New-Object System.Drawing.Bitmap($upW, $upH, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $gu = [System.Drawing.Graphics]::FromImage($up)
  $gu.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $gu.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
  $gu.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $gu.DrawImage($crop, (New-Object System.Drawing.Rectangle(0, 0, $upW, $upH)), (New-Object System.Drawing.Rectangle($minX, $minY, $trimW, $trimH)), [System.Drawing.GraphicsUnit]::Pixel)
  $gu.Dispose()
  $crop.Dispose()

  $savePath = Join-Path $outDir ($name + ".png")
  $up.Save($savePath, [System.Drawing.Imaging.ImageFormat]::Png)
  $up.Dispose()
  Write-Output "Saved $name.png ($upW x $upH)"
}

# Poses principales (body)
Extract-Sprite "normal" 392 462 106 232 @(48, 80, 50, 96)
Extract-Sprite "explaining" 518 464 134 231 @(45, 76, 50, 96)
Extract-Sprite "pointing" 648 460 106 234 @(48, 80, 50, 96)
Extract-Sprite "thinking" 758 460 102 234 @(48, 80, 50, 96)
Extract-Sprite "walking" 886 434 156 260 @(45, 80, 50, 96)
Extract-Sprite "running" 1044 434 150 260 @(45, 80, 50, 96)
Extract-Sprite "jumping" 1205 408 168 286 @(45, 80, 50, 96) $true
Extract-Sprite "celebrating" 1384 434 135 256 @(48, 78, 50, 96)

# Acciones extra (working with laptop, phone)
Extract-Sprite "working" 388 745 124 196 @(50, 95)
Extract-Sprite "phone" 515 740 118 200 @(50, 95)

# Expresiones cercanas (close-up bust / portrait)
Extract-Sprite "happy" 386 34 150 156 @()
Extract-Sprite "surprised" 696 26 145 164 @()
Extract-Sprite "confused" 1185 224 180 148 @()
Extract-Sprite "excited" 845 218 175 154 @()

$srcBmp.Dispose()
