import sys, torch, onnx, sentencepiece as spm
from transformers import AutoModel
from onnxruntime.quantization import quantize_dynamic, QuantType
src, out = sys.argv[1], sys.argv[2]
m = AutoModel.from_pretrained(src, trust_remote_code=True).eval()
asr = m.model
enc = asr.encoder
head = asr.heads["e2e"]

class Enc(torch.nn.Module):
    def __init__(s): super().__init__(); s.e = enc
    def forward(s, audio_signal, length):
        y, l = s.e(audio_signal, length)
        return y, l.to(torch.int32)

class Dec(torch.nn.Module):
    def __init__(s): super().__init__(); s.d = head.decoder
    def forward(s, x, x_len, h, c):
        emb = s.d.embed(x.long())
        g, (h2, c2) = s.d.lstm(emb.transpose(0, 1), (h, c))
        return g.permute(1, 2, 0), x_len, h2, c2

class Join(torch.nn.Module):
    def __init__(s): super().__init__(); s.j = head.joint
    def forward(s, enc, dec):
        return s.j.joint(enc.transpose(1, 2), dec.transpose(1, 2))

with torch.no_grad():
    feats = torch.randn(1, 64, 200); ln = torch.tensor([200], dtype=torch.int64)
    torch.onnx.export(Enc(), (feats, ln), f"{out}/encoder.onnx", opset_version=17, dynamo=False,
        input_names=["audio_signal", "length"], output_names=["encoded", "encoded_len"],
        dynamic_axes={"audio_signal": {0: "N", 2: "T"}, "length": {0: "N"}, "encoded": {0: "N", 2: "T2"}, "encoded_len": {0: "N"}})
    x = torch.zeros(1, 1, dtype=torch.int32); xl = torch.ones(1, dtype=torch.int32)
    h = torch.zeros(1, 1, 320); c = torch.zeros(1, 1, 320)
    torch.onnx.export(Dec(), (x, xl, h, c), f"{out}/decoder.onnx", opset_version=17, dynamo=False,
        input_names=["x", "unused_x_len.1", "h.1", "c.1"], output_names=["dec", "unused_x_len", "h", "c"],
        dynamic_axes={"x": {0: "N"}, "unused_x_len.1": {0: "N"}, "h.1": {1: "N"}, "c.1": {1: "N"}, "dec": {0: "N"}, "unused_x_len": {0: "N"}, "h": {1: "N"}, "c": {1: "N"}})
    torch.onnx.export(Join(), (torch.zeros(1, 768, 1), torch.zeros(1, 320, 1)), f"{out}/joiner.onnx", opset_version=17, dynamo=False,
        input_names=["enc", "dec"], output_names=["joint"],
        dynamic_axes={"enc": {0: "N", 2: "T"}, "dec": {0: "N", 2: "U"}, "joint": {0: "N", 1: "T", 2: "U"}})

meta = dict(vocab_size="1024", pred_rnn_layers="1", pred_hidden="320", normalize_type="", subsampling_factor="4",
    model_type="EncDecRNNTBPEModel", version="4", model_author="https://github.com/salute-developers/GigaAM",
    license="https://huggingface.co/ai-sage/GigaAM-v4/blob/main/LICENSE", language="Russian, English",
    comment="v4 e2e rnnt (naslukh export)", is_giga_am="1")
mo = onnx.load(f"{out}/encoder.onnx")
for k, v in meta.items():
    p = mo.metadata_props.add(); p.key = k; p.value = v
onnx.save(mo, f"{out}/encoder.onnx")
quantize_dynamic(f"{out}/encoder.onnx", f"{out}/encoder.int8.onnx", weight_type=QuantType.QUInt8)

sp = spm.SentencePieceProcessor(model_file=f"{src}/e2e_tokenizer.model")
with open(f"{out}/tokens.txt", "w", encoding="utf-8") as f:
    for i in range(sp.get_piece_size()): f.write(f"{sp.id_to_piece(i)} {i}\n")
    f.write(f"<blk> {sp.get_piece_size()}\n")
print("pieces", sp.get_piece_size())
