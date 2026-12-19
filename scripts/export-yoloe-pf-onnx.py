#!/usr/bin/env python3
"""
Export Ultralytics YOLOE-26s Prompt-Free (4,585 open-vocab classes) into a
compact mobile-friendly ONNX detector (`yoloe-26s-pf-det.onnx`) + background
class ID blacklist (`yoloe_pf_excluded_ids.txt`).

Why post-graph reduction matters for Android ONNX Runtime:
- Raw yoloe-26s-seg-pf.onnx outputs (1, 4621, 8400) = 154 MB float tensor +
  (1, 32, 160, 160) mask proto, causing massive Java heap allocation / GC.
- Wrapping with ONNX Slice + ReduceMax + ArgMax collapses the output to
  (1, 6, 8400) = [cx, cy, bw, bh, max_score, class_id] (~200 KB, 770x smaller)
  and drops the unused segmentation proto output.
"""

import argparse
import os
import sys
import onnx
from onnx import helper, TensorProto
from ultralytics import YOLOE

EXCLUDE_LABELS = {
    "person", "man", "woman", "boy", "girl", "face", "hand", "arm", "leg",
    "keyboard", "computer keyboard", "mouse", "computer mouse", "monitor",
    "laptop", "screen", "desk", "table", "chair", "shelf", "shelving",
    "supermarket", "storefront", "store", "shop", "aisle", "gallery",
    "boardwalk", "bridge", "box girder bridge", "building", "wall", "floor",
    "ceiling", "window", "door", "sign", "signboard", "trolley", "cart",
    "studio shot", "still life", "background", "room", "interior",
}


def build_compact_det_onnx(raw_onnx_path: str, out_onnx_path: str, num_classes: int) -> None:
    model = onnx.load(raw_onnx_path)
    graph = model.graph

    # Raw YOLOE-26s-seg-pf has output0: [1, 4 + num_classes + 32, 8400]
    raw_out = graph.output[0]
    raw_out_name = raw_out.name

    # Constants for Slice
    c0 = helper.make_tensor("det_c0", TensorProto.INT64, [1], [0])
    c4 = helper.make_tensor("det_c4", TensorProto.INT64, [1], [4])
    c_end = helper.make_tensor("det_cend", TensorProto.INT64, [1], [4 + num_classes])
    c_axis1 = helper.make_tensor("det_axis1", TensorProto.INT64, [1], [1])
    graph.initializer.extend([c0, c4, c_end, c_axis1])

    # 1. Slice boxes: [1, 4, 8400]
    n_boxes = helper.make_node(
        "Slice",
        inputs=[raw_out_name, "det_c0", "det_c4", "det_axis1"],
        outputs=["det_boxes"],
        name="det_slice_boxes",
    )
    # 2. Slice class scores: [1, num_classes, 8400]
    n_scores = helper.make_node(
        "Slice",
        inputs=[raw_out_name, "det_c4", "det_cend", "det_axis1"],
        outputs=["det_scores"],
        name="det_slice_scores",
    )
    # 3. ReduceMax along axis 1 (opset 17 uses axes attribute) -> [1, 1, 8400]
    n_max = helper.make_node(
        "ReduceMax",
        inputs=["det_scores"],
        outputs=["det_max_score"],
        axes=[1],
        keepdims=1,
        name="det_reduce_max",
    )
    # 4. ArgMax along axis 1 -> [1, 1, 8400] (int64) -> Cast to float32
    n_argmax = helper.make_node(
        "ArgMax",
        inputs=["det_scores"],
        outputs=["det_cls_id_i64"],
        axis=1,
        keepdims=1,
        name="det_argmax",
    )
    n_cast = helper.make_node(
        "Cast",
        inputs=["det_cls_id_i64"],
        outputs=["det_cls_id_f32"],
        to=TensorProto.FLOAT,
        name="det_cast_cls",
    )
    # 5. Concat [boxes, max_score, cls_id] along axis 1 -> [1, 6, 8400]
    n_concat = helper.make_node(
        "Concat",
        inputs=["det_boxes", "det_max_score", "det_cls_id_f32"],
        outputs=["detections"],
        axis=1,
        name="det_concat_out",
    )

    graph.node.extend([n_boxes, n_scores, n_max, n_argmax, n_cast, n_concat])

    # Replace graph outputs with ONLY [1, 6, 8400] (drop mask proto output1)
    del graph.output[:]
    det_out = helper.make_tensor_value_info("detections", TensorProto.FLOAT, [1, 6, 8400])
    graph.output.append(det_out)

    # Prune dead mask-branch nodes that no longer feed 'detections'
    needed = {"detections"}
    for node in reversed(graph.node):
        if any(o in needed for o in node.output):
            for inp in node.input:
                if inp:
                    needed.add(inp)
    kept_nodes = [n for n in graph.node if any(o in needed for o in n.output)]
    del graph.node[:]
    graph.node.extend(kept_nodes)

    kept_inits = [init for init in graph.initializer if init.name in needed]
    del graph.initializer[:]
    graph.initializer.extend(kept_inits)

    onnx.checker.check_model(model)
    onnx.save(model, out_onnx_path)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--weights", default="yoloe-26s-seg-pf.pt", help="Path or name of yoloe-26s-seg-pf.pt")
    parser.add_argument("--out-dir", default="web/android/app/src/main/assets/models", help="Output directory")
    parser.add_argument("--imgsz", type=int, default=640)
    args = parser.parse_args()

    os.makedirs(args.out_dir, exist_ok=True)
    model = YOLOE(args.weights)
    names = model.names if isinstance(model.names, dict) else {i: n for i, n in enumerate(model.names)}
    num_classes = len(names)
    print(f"[export-yoloe-pf] Loaded {args.weights}, classes={num_classes}")

    raw_onnx = model.export(format="onnx", imgsz=args.imgsz, opset=17, simplify=False)
    out_onnx = os.path.join(args.out_dir, "yoloe-26s-pf-det.onnx")
    build_compact_det_onnx(raw_onnx, out_onnx, num_classes)

    # Save excluded background class IDs (one integer per line)
    excluded_ids = sorted(
        int(cid) for cid, cname in names.items()
        if str(cname).strip().lower() in EXCLUDE_LABELS
    )
    excl_path = os.path.join(args.out_dir, "yoloe_pf_excluded_ids.txt")
    with open(excl_path, "w", encoding="utf-8") as f:
        for cid in excluded_ids:
            f.write(f"{cid}\n")

    size_mb = os.path.getsize(out_onnx) / (1024 * 1024)
    print(f"[export-yoloe-pf] Saved {out_onnx} ({size_mb:.2f} MB), excluded_ids={len(excluded_ids)} -> {excl_path}")

    # Clean up intermediate raw onnx if created alongside weights
    if os.path.abspath(raw_onnx) != os.path.abspath(out_onnx) and os.path.exists(raw_onnx):
        try:
            os.remove(raw_onnx)
        except OSError:
            pass


if __name__ == "__main__":
    main()
