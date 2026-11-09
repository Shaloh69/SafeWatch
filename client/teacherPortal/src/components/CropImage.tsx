'use client';
// Crops and thumbnails (S2 R-25 / R-4). TWIN FILE: identical in both apps. The API returns worker crops as short-lived
// signed paths (/api/media/crop/<token>); those load from the API origin and skip next/image optimisation (a signed,
// expiring, private URL must not be fetched and cached by the Next server). Legacy https and /fixtures URLs keep the
// normal next/image path.
import Image, { type ImageProps } from 'next/image';

export const mediaSrc = (u: string) => (u.startsWith('/api/') ? `${process.env.NEXT_PUBLIC_API_URL ?? ''}${u}` : u);

export default function CropImage({ src, ...rest }: Omit<ImageProps, 'src'> & { src: string }) {
  const api = src.startsWith('/api/');
  // eslint-disable-next-line jsx-a11y/alt-text
  return <Image src={mediaSrc(src)} unoptimized={api} {...rest} />;
}
