# 第三方素材出处

## 引擎声

`public/assets/cars/*/audio/engine_*.wav` 共 12 个文件，来自 [tesla-pi](https://github.com/elwinchia/tesla-pi) 项目 `static/sounds/` 目录中的 `*-es-*-long.ogg` 循环。这些循环由 tesla-pi 项目使用 [engine-sim](https://github.com/ange-yaghi/engine-sim)（作者 AngeTheGreat）离线渲染。本仓库只把它们转换为单声道、44.1 kHz、16 bit 的 WAV，没有剪切或调整音量。

| 车型 | 文件 | 来源 | 录制转速（rpm） |
| --- | --- | --- | ---: |
| 雨燕 GTi（直列四缸） | `cars/hatch/audio/engine_on_low.wav` | `i4-es-on-1950-long.ogg` | 1950 |
| | `cars/hatch/audio/engine_on_mid.wav` | `i4-es-on-3800-long.ogg` | 3800 |
| | `cars/hatch/audio/engine_on_high.wav` | `i4-es-on-6300-long.ogg` | 6300 |
| | `cars/hatch/audio/engine_off_mid.wav` | `i4-es-off-3800-long.ogg` | 3800 |
| 金雕 R（直列六缸） | `cars/coupe/audio/engine_on_low.wav` | `i6-es-on-1950-long.ogg` | 1950 |
| | `cars/coupe/audio/engine_on_mid.wav` | `i6-es-on-3850-long.ogg` | 3850 |
| | `cars/coupe/audio/engine_on_high.wav` | `i6-es-on-6400-long.ogg` | 6400 |
| | `cars/coupe/audio/engine_off_mid.wav` | `i6-es-off-3850-long.ogg` | 3850 |
| 雷隼 AWD（水平对置四缸） | `cars/rally/audio/engine_on_low.wav` | `boxer-es-on-1950-long.ogg` | 1950 |
| | `cars/rally/audio/engine_on_mid.wav` | `boxer-es-on-3900-long.ogg` | 3900 |
| | `cars/rally/audio/engine_on_high.wav` | `boxer-es-on-6400-long.ogg` | 6400 |
| | `cars/rally/audio/engine_off_mid.wav` | `boxer-es-off-3900-long.ogg` | 3900 |

### tesla-pi：BSD 3-Clause License

```
BSD 3-Clause License

Copyright (c) 2022 Marc Dubois (upstream: tesla-carplay)
Copyright (c) 2026 Tesla-Pi contributors

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this
   list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.

3. Neither the name of the copyright holder nor the names of its contributors
   may be used to endorse or promote products derived from this software
   without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND
ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE FOR
ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON
ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

### engine-sim：MIT License

```
Copyright 2022 AngeTheGreat (Ange Yaghi)

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
```

## 音效

| 文件 | 来源 | 许可 |
| --- | --- | --- |
| `tyre_skid.wav` | 由 Gemini 为本项目制作，未使用第三方录音 | — |
| `surface_gravel.wav` | 由 Gemini 为本项目制作，未使用第三方录音 | — |
| `impact_light.wav` | Freesound 151624，qubodup，Clank Car Crash Collision | CC0 1.0 |
| `impact_heavy.wav` | Freesound 237375（squareal，Car Crash）打底，叠加 Freesound 40158（moxobna，crash.wav） | CC0 1.0 |
| `shift.wav` | Freesound 697837，conicity，Shifting Lotus Elise 6-1 Interior | CC0 1.0 |

Freesound 网址为 `https://freesound.org/s/<编号>/`。各文件经剪辑、混音后转为单声道 44.1 kHz 16 bit WAV。

## 菜单音乐《追逐落日》

第七版，十轨原创器乐曲。游戏内的 sunset.mp3 从 48 kHz 无损母带转为 128 kbps 立体声。

旋律和编曲均为原创。这版把钢琴双手、四部弦乐、两把电吉他、电贝斯和鼓分开演奏。弦乐包括长弓、跳弓和低音提琴拨弦。用脚本写谱、处理采样，再以 Ardour 8.12 控制十条音轨的音量并导出合奏。

- 钢琴采样来自 Alexander Holm 的 [Salamander Grand Piano V3](https://github.com/sfzinstruments/SalamanderGrandPiano)，按 [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) 许可使用。采样经过剪裁、移调、力度编排和混音。
- 鼓组采样来自 Lars Muldjord 的 [MuldjordKit 3.0](https://www.drumgizmo.org/wiki/doku.php?id=kits:muldjordkit)，使用 Roberto 整理的 [FreePats 立体声版](https://freepats.zenvoid.org/Percussion/acoustic-drum-kit.html#MuldjordKit)，按 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 许可使用。采样经过剪裁、重采样、均衡、节奏编排和混音。
- 其余录音采用 [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)。本页只列采样授权。
