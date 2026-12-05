#!/usr/bin/env bash
# Downloads the sample clips listed in samples/README.md and derives the two bad clips.
# Needs yt-dlp (`.venv/bin/pip install yt-dlp`) and ffmpeg.
set -euo pipefail
cd "$(dirname "$0")/.."
YTDLP="${YTDLP:-.venv/bin/yt-dlp}"
FORMAT='bv*[ext=mp4][height<=1080]+ba[ext=m4a]/b[ext=mp4]/b'
fetch() {  # fetch <name> <url>
  if [ -f "samples/$1.mp4" ]; then echo "have $1"; return; fi
  "$YTDLP" -q --no-warnings -f "$FORMAT" --merge-output-format mp4 -o "samples/$1.%(ext)s" "$2"
  echo "fetched $1"
}
mkdir -p samples
fetch common_sample            "https://youtube.com/shorts/TRvg083BrXY"
fetch lowbar_side_26s          "https://www.youtube.com/watch?v=z8gpuP7E1Lw"
fetch highbar_side_25s         "https://www.youtube.com/watch?v=2IcqTqwum60"
fetch lowbar_good_bad_reps_17s "https://www.youtube.com/watch?v=rInizqBudBA"
fetch backsquat_side_21s       "https://www.youtube.com/watch?v=LpnCDCaMsFU"
[ -f samples/bad_feet_cut_off.mp4 ] || ffmpeg -v error -y -i samples/common_sample.mp4 -vf "crop=iw:ih*0.62:0:0" -c:v libx264 -preset veryfast -an samples/bad_feet_cut_off.mp4
[ -f samples/bad_rotated.mp4 ]      || ffmpeg -v error -y -i samples/common_sample.mp4 -vf "transpose=1" -c:v libx264 -preset veryfast -an samples/bad_rotated.mp4
ls -la samples/*.mp4
