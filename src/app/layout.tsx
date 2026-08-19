import type { Metadata, Viewport } from 'next';
import '../estilos/global.css';

export const metadata: Metadata = {
  title: 'Halo',
  description: 'Un cuaderno de dinero que no miente.',
};

export const viewport: Viewport = {
  // El color de la barra del navegador tiene que ser el del fondo, o en móvil
  // aparece una franja clara encima de una aplicación oscura.
  themeColor: '#1c1c1e',
  width: 'device-width',
  initialScale: 1,
  // Sin `maximumScale`: bloquear el zoom es una barrera de accesibilidad, y en
  // una pantalla de importes es justo lo que alguien puede necesitar.
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es">
      {/* En escritorio es el mismo layout centrado a 480 px (D15). No hay
          sidebar, ni dos columnas, ni tablas anchas. */}
      <body>
        <div className="mx-auto min-h-dvh w-full max-w-[480px]">{children}</div>
      </body>
    </html>
  );
}
