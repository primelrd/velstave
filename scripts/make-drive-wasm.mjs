// Builds public/plugins/drive.wasm, the example WebAssembly plugin, byte by
// byte (no toolchain needed), then tests it. Layout Velstave expects:
// memory, in_ptr(), out_ptr(), process(frames), param_count(), set_param(i, v).
// The effect is a soft-clipping drive: y = x(1+k) / (1 + k|x|), k = drive * 8.
import { writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const u32 = (n) => {
  const out = [];
  do {
    let b = n & 0x7f;
    n >>>= 7;
    if (n) b |= 0x80;
    out.push(b);
  } while (n);
  return out;
};
const f32 = (v) => [...new Uint8Array(new Float32Array([v]).buffer)];
const str = (s) => [...u32(s.length), ...Buffer.from(s)];
const vec = (items) => [...u32(items.length), ...items.flat()];
const section = (id, body) => [id, ...u32(body.length), ...body];
const I32 = 0x7f, F32 = 0x7d;

const types = vec([
  [0x60, 0x00, 0x01, I32], // () -> i32
  [0x60, 0x02, I32, F32, 0x00], // (i32, f32) -> ()
  [0x60, 0x01, I32, 0x00], // (i32) -> ()
]);
const funcs = vec([[0], [0], [0], [1], [2]]);
const memory = vec([[0x00, 0x01]]); // min 1 page
const globals = vec([[F32, 0x01, 0x43, ...f32(0.5), 0x0b]]); // drive = 0.5
const exportsSec = vec([
  [...str('memory'), 0x02, 0],
  [...str('in_ptr'), 0x00, 0],
  [...str('out_ptr'), 0x00, 1],
  [...str('param_count'), 0x00, 2],
  [...str('set_param'), 0x00, 3],
  [...str('process'), 0x00, 4],
]);

const body = (locals, code) => {
  const b = [...locals, ...code, 0x0b];
  return [...u32(b.length), ...b];
};
const OUT = [0x41, 0x80, 0x04]; // i32.const 512
const code = vec([
  body([0x00], [0x41, 0x00]), // in_ptr -> 0
  body([0x00], OUT), // out_ptr -> 512
  body([0x00], [0x41, 0x01]), // param_count -> 1
  body([0x00], [0x20, 0x01, 0x24, 0x00]), // set_param: drive = value
  body(
    [0x02, 0x01, I32, 0x02, F32], // locals: i (1), x (2), k (3)
    [
      0x23, 0x00, 0x43, ...f32(8), 0x94, 0x21, 0x03, // k = drive * 8
      0x02, 0x40, 0x03, 0x40, // block, loop
      0x20, 0x01, 0x20, 0x00, 0x4e, 0x0d, 0x01, // if i >= n break
      0x20, 0x01, 0x41, 0x02, 0x74, 0x2a, 0x02, 0x00, 0x21, 0x02, // x = in[i]
      0x20, 0x01, 0x41, 0x02, 0x74, ...OUT, 0x6a, // &out[i]
      0x20, 0x02, 0x43, ...f32(1), 0x20, 0x03, 0x92, 0x94, // x * (1 + k)
      0x43, ...f32(1), 0x20, 0x03, 0x20, 0x02, 0x8b, 0x94, 0x92, // 1 + k|x|
      0x95, 0x38, 0x02, 0x00, // out[i] = ratio
      0x20, 0x01, 0x41, 0x01, 0x6a, 0x21, 0x01, // i++
      0x0c, 0x00, 0x0b, 0x0b, // continue; end loop; end block
    ],
  ),
]);

const bytes = new Uint8Array([
  0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
  ...section(1, types),
  ...section(3, funcs),
  ...section(5, memory),
  ...section(6, globals),
  ...section(7, exportsSec),
  ...section(10, code),
]);

if (!WebAssembly.validate(bytes)) throw new Error('drive.wasm does not validate');
const { instance } = await WebAssembly.instantiate(bytes, {});
const ex = instance.exports;
const mem = new Float32Array(ex.memory.buffer);
mem.set([0, 0.1, 0.5, 1, -1], ex.in_ptr() >> 2);
ex.set_param(0, 0.5);
ex.process(5);
const out = [...mem.subarray(ex.out_ptr() >> 2, (ex.out_ptr() >> 2) + 5)].map((v) => +v.toFixed(4));
const expect = [0, 0.1, 0.5, 1, -1].map((x) => +((x * 5) / (1 + 4 * Math.abs(x))).toFixed(4));
if (JSON.stringify(out) !== JSON.stringify(expect)) throw new Error(`drive.wasm wrong output ${out} vs ${expect}`);

const dest = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'plugins');
mkdirSync(dest, { recursive: true });
writeFileSync(join(dest, 'drive.wasm'), bytes);
console.log(`drive.wasm: ${bytes.length} bytes, test output ${out.join(', ')}`);
