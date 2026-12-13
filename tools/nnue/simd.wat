;; WebAssembly SIMD kernel for Shocker's neural evaluation (int16 accumulators).
;; Build: node tools/nnue/build-wasm.js  (embeds the module into engine.js)
;; All pointers are byte offsets into the exported memory; $n = hidden size * 2 (bytes per accumulator).
(module
  (memory (export "mem") 1)

  ;; dst = src + w[a] - w[b]          (quiet move)
  (func (export "d2") (param $src i32) (param $dst i32) (param $a i32) (param $b i32) (param $n i32)
    (local $i i32)
    (loop $L
      (v128.store (i32.add (local.get $dst) (local.get $i))
        (i16x8.sub
          (i16x8.add (v128.load (i32.add (local.get $src) (local.get $i)))
                     (v128.load (i32.add (local.get $a) (local.get $i))))
          (v128.load (i32.add (local.get $b) (local.get $i)))))
      (local.set $i (i32.add (local.get $i) (i32.const 16)))
      (br_if $L (i32.lt_u (local.get $i) (local.get $n)))))

  ;; dst = src + w[a] - w[b] - w[c]   (capture)
  (func (export "d3") (param $src i32) (param $dst i32) (param $a i32) (param $b i32) (param $c i32) (param $n i32)
    (local $i i32)
    (loop $L
      (v128.store (i32.add (local.get $dst) (local.get $i))
        (i16x8.sub
          (i16x8.sub
            (i16x8.add (v128.load (i32.add (local.get $src) (local.get $i)))
                       (v128.load (i32.add (local.get $a) (local.get $i))))
            (v128.load (i32.add (local.get $b) (local.get $i))))
          (v128.load (i32.add (local.get $c) (local.get $i)))))
      (local.set $i (i32.add (local.get $i) (i32.const 16)))
      (br_if $L (i32.lt_u (local.get $i) (local.get $n)))))

  ;; dst = src + w[a] - w[b] + w[c] - w[d]   (castling)
  (func (export "d4") (param $src i32) (param $dst i32) (param $a i32) (param $b i32) (param $c i32) (param $d i32) (param $n i32)
    (local $i i32)
    (loop $L
      (v128.store (i32.add (local.get $dst) (local.get $i))
        (i16x8.sub
          (i16x8.add
            (i16x8.sub
              (i16x8.add (v128.load (i32.add (local.get $src) (local.get $i)))
                         (v128.load (i32.add (local.get $a) (local.get $i))))
              (v128.load (i32.add (local.get $b) (local.get $i))))
            (v128.load (i32.add (local.get $c) (local.get $i))))
          (v128.load (i32.add (local.get $d) (local.get $i)))))
      (local.set $i (i32.add (local.get $i) (i32.const 16)))
      (br_if $L (i32.lt_u (local.get $i) (local.get $n)))))

  ;; dst += w[a]
  (func (export "add") (param $dst i32) (param $a i32) (param $n i32)
    (local $i i32)
    (loop $L
      (v128.store (i32.add (local.get $dst) (local.get $i))
        (i16x8.add (v128.load (i32.add (local.get $dst) (local.get $i)))
                   (v128.load (i32.add (local.get $a) (local.get $i)))))
      (local.set $i (i32.add (local.get $i) (i32.const 16)))
      (br_if $L (i32.lt_u (local.get $i) (local.get $n)))))

  ;; sum_j clamp(x[j], 0, q) * w[j] + clamp(y[j], 0, q) * w[H + j]
  (func (export "out") (param $x i32) (param $y i32) (param $w i32) (param $n i32) (param $qa i32) (result i32)
    (local $i i32) (local $s v128) (local $z v128) (local $q v128) (local $w2 i32)
    (local.set $q (i16x8.splat (local.get $qa)))
    (local.set $w2 (i32.add (local.get $w) (local.get $n)))
    (loop $L
      (local.set $s (i32x4.add (local.get $s)
        (i32x4.dot_i16x8_s
          (i16x8.min_s (i16x8.max_s (v128.load (i32.add (local.get $x) (local.get $i))) (local.get $z)) (local.get $q))
          (v128.load (i32.add (local.get $w) (local.get $i))))))
      (local.set $s (i32x4.add (local.get $s)
        (i32x4.dot_i16x8_s
          (i16x8.min_s (i16x8.max_s (v128.load (i32.add (local.get $y) (local.get $i))) (local.get $z)) (local.get $q))
          (v128.load (i32.add (local.get $w2) (local.get $i))))))
      (local.set $i (i32.add (local.get $i) (i32.const 16)))
      (br_if $L (i32.lt_u (local.get $i) (local.get $n))))
    (i32.add
      (i32.add (i32x4.extract_lane 0 (local.get $s)) (i32x4.extract_lane 1 (local.get $s)))
      (i32.add (i32x4.extract_lane 2 (local.get $s)) (i32x4.extract_lane 3 (local.get $s)))))
)
