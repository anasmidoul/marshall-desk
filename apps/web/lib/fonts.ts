import { Geist_Pixel } from "next/font/google";

/** Display face for headlines and stat glyphs (landing page and auth panel). */
export const geistPixel = Geist_Pixel({
  subsets: ["latin"],
  variable: "--font-geist-pixel",
});
