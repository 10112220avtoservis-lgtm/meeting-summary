import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Итоги встречи — резюме и задачи из расшифровки",
  description: "Вставьте текст встречи и получите краткое резюме и список задач с ответственными.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ru">
      <body>{children}</body>
    </html>
  );
}
