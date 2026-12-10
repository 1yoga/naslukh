# Third-party notices

The MIT license in `LICENSE` covers the original `@naslukh/speech-rn` code. It does not replace the licenses of the native dependency or the separately downloaded models. No model weights or sherpa-onnx binaries are included in this npm package.

## sherpa-onnx

Android builds resolve `com.github.k2-fsa.sherpa-onnx:sherpa-onnx:v1.13.5` from JitPack. sherpa-onnx is licensed under Apache License 2.0. Preserve its license and any applicable upstream notices when distributing an Android app that includes its binary.

License: https://github.com/k2-fsa/sherpa-onnx/blob/v1.13.5/LICENSE

## GigaAM v4 model

The separately downloaded GigaAM v4 RNN-T model (e2e head) is based on work by the GigaChat Team (ai-sage), licensed under MIT. The model archive includes the upstream `LICENSE` alongside the ONNX files.

Model and license: https://huggingface.co/ai-sage/GigaAM-v4

Converted to the sherpa-onnx NeMo transducer layout by this project with `scripts/export-gigaam-v4-sherpa.py`.

## Silero VAD model

The separately downloaded `silero_vad.onnx` is from the Silero Team, licensed under MIT. Its copyright and permission notice follow. The versioned `naslukh-models-0.2.0.zip` archive includes this notice as `naslukh-models/SILERO_VAD_LICENSE.txt`; preserve it when redistributing the model.

Source: https://github.com/snakers4/silero-vad/blob/master/LICENSE

MIT License

Copyright (c) 2020-present Silero Team

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
