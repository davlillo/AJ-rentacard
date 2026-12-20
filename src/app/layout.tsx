import type { Metadata } from "next";
import "@fontsource-variable/geist";
import "./globals.css";
import "./operations.css";
import "./theme.css";
import { AppShell } from "@/components/templates/app-shell";
import { OperationalRouteGate } from "@/components/templates/operational-route-gate";
export const metadata:Metadata={title:"AJ · Renta y taller",icons:{icon:"/aj-icon.svg"},description:"Su flota, su taller y sus números. Un solo lugar para mover su negocio."};
export default function RootLayout({children}:{children:React.ReactNode}){return <html lang="es"><body><AppShell><OperationalRouteGate>{children}</OperationalRouteGate></AppShell></body></html>;}
