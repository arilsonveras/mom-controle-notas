import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "MOM | Controle de Notas",
  description: "Gestão escolar de turmas, alunos, notas e recuperação."
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="pt-BR"><body>{children}</body></html>;
}