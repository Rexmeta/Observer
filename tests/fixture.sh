#!/bin/bash
set -eu
mkdir -p tmp
curl -fsSL https://raw.githubusercontent.com/scikit-image/scikit-image/v0.24.0/skimage/data/astronaut.png -o tmp/astro.png
ffmpeg -loglevel error -y -loop 1 -i tmp/astro.png -f lavfi -i "aevalsrc=0.25*sin(2*PI*150*t)*not(between(t\,1\,1.5)):s=16000" -vf "crop=384:216:32:0,scale=960:540,drawbox=x=0:y=0:w=40:h=40:color=white:t=fill:enable='between(t,2,2.1)'" -t 6 -pix_fmt yuv420p -threads 2 tmp/test.mp4
