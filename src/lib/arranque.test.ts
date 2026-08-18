import { describe, expect, it } from 'vitest';
import { destinoDeArranque, monedaSugerida, type EstadoArranque } from './arranque';

const estado = (p: Partial<EstadoArranque> = {}): EstadoArranque => ({
  sesionCargando: false,
  haySesion: false,
  perfil: 'ausente',
  ...p,
});

describe('a dónde va alguien al abrir', () => {
  it('sin sesión, a la pantalla de acceso', () => {
    expect(destinoDeArranque(estado({ haySesion: false }))).toBe('acceso');
  });

  it('con sesión y sin perfil, al alta', () => {
    expect(destinoDeArranque(estado({ haySesion: true, perfil: 'ausente' }))).toBe('alta');
  });

  it('con sesión y perfil, a la aplicación', () => {
    expect(destinoDeArranque(estado({ haySesion: true, perfil: 'presente' }))).toBe('aplicacion');
  });
});

describe('con algo cargando no se redirige a ninguna parte', () => {
  // Este test parece trivial y no lo es: es un fallo que solo se ve en un
  // arranque lento, o sea, en el teléfono de otra persona.
  it('con el perfil CARGANDO no se manda al alta a quien ya la hizo', () => {
    expect(destinoDeArranque(estado({ haySesion: true, perfil: 'cargando' }))).toBe('esperar');
    expect(destinoDeArranque(estado({ haySesion: true, perfil: 'cargando' }))).not.toBe('alta');
  });

  it('con la sesión cargando tampoco se manda a acceso', () => {
    expect(destinoDeArranque(estado({ sesionCargando: true }))).toBe('esperar');
    expect(destinoDeArranque(estado({ sesionCargando: true, perfil: 'presente' }))).toBe('esperar');
  });

  it('«cargando» y «ausente» no son lo mismo, nunca', () => {
    const cargando = destinoDeArranque(estado({ haySesion: true, perfil: 'cargando' }));
    const ausente = destinoDeArranque(estado({ haySesion: true, perfil: 'ausente' }));
    expect(cargando).not.toBe(ausente);
  });
});

describe('ninguna condición posterior anula a una anterior', () => {
  it('la sesión cargando gana sobre todo lo demás', () => {
    for (const perfil of ['cargando', 'ausente', 'presente'] as const) {
      for (const haySesion of [true, false]) {
        expect(destinoDeArranque({ sesionCargando: true, haySesion, perfil })).toBe('esperar');
      }
    }
  });

  it('sin sesión, el estado del perfil da igual', () => {
    for (const perfil of ['cargando', 'ausente', 'presente'] as const) {
      expect(destinoDeArranque(estado({ haySesion: false, perfil }))).toBe('acceso');
    }
  });
});

describe('la moneda se propone con el país, no con el idioma', () => {
  it('mismo idioma, distinta moneda', () => {
    expect(monedaSugerida(['es-PE'])).toBe('PEN');
    expect(monedaSugerida(['es-MX'])).toBe('MXN');
    expect(monedaSugerida(['es-CL'])).toBe('CLP');
    expect(monedaSugerida(['pt-BR'])).toBe('BRL');
  });

  it('un idioma sin región no dice nada del país', () => {
    expect(monedaSugerida(['es'])).toBeNull();
    expect(monedaSugerida(['pt'])).toBeNull();
  });

  it('recorre los locales en orden hasta encontrar uno que sirva', () => {
    expect(monedaSugerida(['es', 'qq-ZZ', 'es-PE'])).toBe('PEN');
  });

  it('un país desconocido devuelve null; no se inventa una moneda', () => {
    // Empezar con la moneda equivocada significa rehacer las cuentas.
    expect(monedaSugerida(['es-ZZ'])).toBeNull();
    expect(monedaSugerida([])).toBeNull();
  });

  it('la moneda propuesta siempre existe en el catálogo', () => {
    for (const l of ['es-PE', 'es-MX', 'pt-BR', 'en-US', 'es-AR', 'es-CO']) {
      const m = monedaSugerida([l]);
      expect(m).not.toBeNull();
    }
  });
});
