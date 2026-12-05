import { ClampToEdgeWrapping, Color, CubeUVReflectionMapping, DataTexture, DataUtils, HalfFloatType,
  LinearFilter, LinearSRGBColorSpace, RGBAFormat } from 'three';

export async function loadMenuProbe(id: 'coast' | 'valley' | 'showroom', signal: AbortSignal) {
  // The live PMREM generator remains the fallback on browsers without gzip decoding.
  if (typeof DecompressionStream === 'undefined') return null;
  try {
    // 安卓打包工具（AAPT）会把 .gz 资源解压并去掉后缀，APK 里只有未压缩的 .bin，所以找不到 .gz 时再找 .bin。
    const base = import.meta.env.BASE_URL + 'assets/env/menu-' + id + '.bin';
    const get = (url: string) => fetch(url, { signal }).then(r => (r.ok ? r : null), () => null);
    const response = await get(base + '.gz') ?? await get(base);
    signal.throwIfAborted();
    if (!response) return null;
    let raw = await response.arrayBuffer();
    if (new Uint8Array(raw)[0] === 0x1f) {
      raw = await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    }
    signal.throwIfAborted();
    const [width, height] = new Uint32Array(raw, 0, 2);
    const count = width * height;
    if (width <= 312 || height < 64 || raw.byteLength !== 8 + 8 * count) return null;
    const planes = new Uint8Array(raw, 8);
    const data = new Uint16Array(4 * count);
    for (let channel = 0; channel < 4; channel++) {
      const lo = channel * count, hi = (4 + channel) * count;
      let i = 0;
      for (let y = 0; y < height; y++) {
        let value = 0;
        for (let x = 0; x < width; x++, i++) {
          value = (value + planes[lo+i] + (planes[hi+i] << 8)) & 65535;
          data[4*i+channel] = value;
        }
      }
    }
    const texture = new DataTexture(data, width, height, RGBAFormat, HalfFloatType, undefined,
      ClampToEdgeWrapping, ClampToEdgeWrapping, LinearFilter, LinearFilter, 1, LinearSRGBColorSpace);
    texture.mapping = CubeUVReflectionMapping;
    texture.needsUpdate = true;
    // Same upper-sky texel as canopyLight, without a GPU-to-CPU readback.
    const pixel = 4 * ((height - 56) * width + 312);
    const fromHalf = DataUtils.fromHalfFloat;
    const sky = new Color(fromHalf(data[pixel]), fromHalf(data[pixel+1]), fromHalf(data[pixel+2]));
    return { texture, sky, dispose: () => texture.dispose() };
  } catch (error) {
    signal.throwIfAborted();
    console.warn('[menu probe]', id, error);
    return null;
  }
}
