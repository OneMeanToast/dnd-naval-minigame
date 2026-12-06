import type {Metadata} from 'next';
import './globals.css';
export const metadata:Metadata={title:'Battle for the Shattered Teeth',description:'A local-first naval command game for the final assault on the Meridian Astrolabe.'};
export default function RootLayout({children}:{children:React.ReactNode}){return <html lang="en"><body>{children}</body></html>;}
