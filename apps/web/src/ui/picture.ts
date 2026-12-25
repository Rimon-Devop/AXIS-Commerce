/**
 * Every shop picture ships in three widths: 960, 480 (`-m`) and 160 (`-s`)
 * pixels. The API only knows the largest.
 */
export const sized = (src: string, size: 's' | 'm') => src.replace(/\.webp$/, `-${size}.webp`);
export const sourceSet = (src: string) => `${sized(src, 'm')} 480w, ${src} 960w`;
