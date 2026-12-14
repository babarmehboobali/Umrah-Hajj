/** v11.3.0: attribution for third-party photos shipped in the app (also in CREDITS.md). */
export interface ImageCredit {
  id: string;
  title: string;
  author: string;
  license: string;
  licenseUrl: string;
  sourceUrl: string;
  changes: string;
}

export const IMAGE_CREDITS: ImageCredit[] = [
  {
    id: 'makkah',
    title: 'Kaaba, Never still',
    author: 'omar_chatriwala',
    license: 'CC BY 2.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/2.0/',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Kaaba,_Never_still.jpg',
    changes: 'Cropped to portrait and compressed to WebP.',
  },
  {
    id: 'madinah',
    title: 'Green Dome of Al-Masjed Al-Nabawi',
    author: 'آرمین (Armin)',
    license: 'CC0 1.0 (public domain)',
    licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Green_Dome_of_Al-Masjed_Al-Nabawi.jpg',
    changes: 'Cropped to portrait and compressed to WebP.',
  },
];
