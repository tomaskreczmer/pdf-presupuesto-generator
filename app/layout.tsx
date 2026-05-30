import type { Metadata } from 'next'

export const metadata: Metadata = {
  title: 'Resolvé Tus Multas — Generador de Presupuestos',
  description: 'Generá presupuestos automáticos a partir del PDF de la competencia',
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="es">
      <body style={{ margin: 0, padding: 0 }}>
        {children}
      </body>
    </html>
  )
}
