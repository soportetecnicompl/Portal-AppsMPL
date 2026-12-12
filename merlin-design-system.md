# Merlin Design System — Referencia de estilos
> Merlin adaptado a la identidad MPL Seguros 2026 (marino #11327b, azul vivo #1141cf, DM Sans).
> Los valores de este archivo son los de `app/globals.css`, que es la fuente de verdad.
> Versión anterior (Editor Visual Merlin, 2026-07-20): azul #2b2e70, Poppins, coral gris.

---

## 1. COLORES

### 1.1 CSS variables

```css
:root {
  /* ── Tipografía ── */
  --font-family: 'DM Sans', sans-serif;

  /* ── Brand Blue ── */
  --blue-hover: #0a1a4a;   /* Hover azul */
  --blue-100: #11327b;   /* Títulos, CTAs sec., labels */
  --blue-80: #415b95;
  --blue-60: #7084b0;
  --blue-50: #8899bd;
  --blue-40: #a0adca;
  --blue-30: #b8c2d7;   /* Deshabilitado / subtle */
  --blue-20: #cfd6e5;
  --blue-10: #e7ebf2;   /* Fondo botón Tertiary */

  /* ── Acento / CTA (Azul Vivo MPL) ── */
  --accent-hover: #0e34a6;   /* Hover del acento */
  --accent-100: #1141cf;   /* CTA primario, enlaces, activo */
  --accent-20: #d0defb;   /* Azul Neutro: fondos suaves, chips */
  --accent-10: #eaf0fd;

  /* ── Coral (alias heredado, solo deshabilitado) ── */
  --coral-hover: #77797a;   /* Hover CTA */
  --coral-100: #919395;   /* CTA primario, destructivo */
  --coral-60: #bdbebf;   /* Deshabilitado fondo */
  --coral-30: #dedfdf;   /* Deshabilitado texto */
  --coral-10: #f4f4f4;

  /* ── Neutrals ── */
  --black-100: #1e1e1e;   /* Texto body principal */
  --black-60: #606060;   /* Placeholder, helper */
  --black-40: #969696;   /* Texto deshabilitado */
  --black-10: #f3f3f3;   /* Hover inputs */
  --black-0: #ffffff;   /* Cards, botón secondary */

  /* ── Background ── */
  --background-page: #f7f8fb;   /* Fondo pantalla, inputs */

  /* ── Error ── */
  --error-200: #610017;
  --error-150: #910022;   /* Border y texto de error */
  --error-100: #c31a2f;
  --error-10: #fbf3f5;

  /* ── Warning ── */
  --warning-200: #5b3100;
  --warning-150: #a16b00;
  --warning-100: #ffc217;
  --warning-10: #fff3d1;

  /* ── Success ── */
  --success-200: #0b3b26;
  --success-150: #1b8959;
  --success-100: #6cdcab;
  --success-10: #f4fdf9;

  /* ── Informative ── */
  --info-200: #052d65;
  --info-150: #0a53a5;
  --info-100: #227ad1;
  --info-10: #f1f9ff;

  /* ── Gradientes ── */
  --gradient-horizontal: linear-gradient(to right, #11327b, #1141cf);
  --gradient-vertical: linear-gradient(to bottom, #1141cf, #11327b);

  /* ── Tamaños de fuente ── */
  --font-size-header: 48px;
  --font-size-title: 28px;
  --font-size-subtitle: 16px;
  --font-size-body: 16px;
  --font-size-caption: 12px;

  /* ── Border radius ── */
  --radius-sm: 12px;   /* Inputs, botones Action */
  --radius-md: 16px;   /* Cards, alerts, toasts */
  --radius-lg: 18px;
  --radius-xl: 20px;
  --radius-pill: 32px;   /* Botones WEB, drop up */
  --radius-full: 100px;   /* Botones APP, tags */

  /* ── Sombras ── */
  --shadow-2: 0px 4px 12px 0px rgba(17,50,123,0.08);
  --shadow-4: 0px 4px 16px 0px rgba(17,50,123,0.08);
  --shadow-8: 0px 8px 20px 0px rgba(17,50,123,0.08);
  --shadow-12: 0px 12px 28px 0px rgba(17,50,123,0.08);
}
```

### 1.2 Tabla de paleta

| Grupo | Token | Valor | Uso |
|---|---|---|---|
| Brand Blue | `--blue-hover` | `#0a1a4a` | Hover azul |
| Brand Blue | `--blue-100` | `#11327b` | Títulos, CTAs sec., labels |
| Brand Blue | `--blue-80` | `#415b95` | — |
| Brand Blue | `--blue-60` | `#7084b0` | — |
| Brand Blue | `--blue-50` | `#8899bd` | — |
| Brand Blue | `--blue-40` | `#a0adca` | — |
| Brand Blue | `--blue-30` | `#b8c2d7` | Deshabilitado / subtle |
| Brand Blue | `--blue-20` | `#cfd6e5` | — |
| Brand Blue | `--blue-10` | `#e7ebf2` | Fondo botón Tertiary |
| Acento / CTA | `--accent-hover` | `#0e34a6` | Hover del acento |
| Acento / CTA | `--accent-100` | `#1141cf` | CTA primario, enlaces, activo |
| Acento / CTA | `--accent-20` | `#d0defb` | Fondos suaves y chips |
| Acento / CTA | `--accent-10` | `#eaf0fd` | — |
| Coral (alias) | `--coral-hover` | `#77797a` | Hover CTA |
| Coral (alias) | `--coral-100` | `#919395` | CTA primario, destructivo |
| Coral (alias) | `--coral-60` | `#bdbebf` | Deshabilitado fondo |
| Coral (alias) | `--coral-30` | `#dedfdf` | Deshabilitado texto |
| Coral (alias) | `--coral-10` | `#f4f4f4` | — |
| Neutrals | `--black-100` | `#1e1e1e` | Texto body principal |
| Neutrals | `--black-60` | `#606060` | Placeholder, helper |
| Neutrals | `--black-40` | `#969696` | Texto deshabilitado |
| Neutrals | `--black-10` | `#f3f3f3` | Hover inputs |
| Neutrals | `--black-0` | `#ffffff` | Cards, botón secondary |
| Background | `--background-page` | `#f7f8fb` | Fondo pantalla, inputs |
| Error | `--error-200` | `#610017` | — |
| Error | `--error-150` | `#910022` | Border y texto de error |
| Error | `--error-100` | `#c31a2f` | — |
| Error | `--error-10` | `#fbf3f5` | — |
| Warning | `--warning-200` | `#5b3100` | — |
| Warning | `--warning-150` | `#a16b00` | — |
| Warning | `--warning-100` | `#ffc217` | — |
| Warning | `--warning-10` | `#fff3d1` | — |
| Success | `--success-200` | `#0b3b26` | — |
| Success | `--success-150` | `#1b8959` | — |
| Success | `--success-100` | `#6cdcab` | — |
| Success | `--success-10` | `#f4fdf9` | — |
| Informative | `--info-200` | `#052d65` | — |
| Informative | `--info-150` | `#0a53a5` | — |
| Informative | `--info-100` | `#227ad1` | — |
| Informative | `--info-10` | `#f1f9ff` | — |

---

## 2. TIPOGRAFÍA

**Font family:** `DM Sans`

| Nivel | Size | Weight | Line-Height |
|---|---|---|---|
| Header | 48px | 500 | 52px |
| Title | 28px | 400 | 32px |
| Subtitle | 16px | 600 | 24px |
| Body | 16px | 400 | 24px |
| Caption | 12px | 700 | 16px |

---

## 3. BORDER RADIUS

| Token | Valor | Uso |
|---|---|---|
| `--radius-sm` | 12px | Inputs, botones Action |
| `--radius-md` | 16px | Cards, alerts, toasts |
| `--radius-lg` | 18px | — |
| `--radius-xl` | 20px | — |
| `--radius-pill` | 32px | Botones WEB, drop up |
| `--radius-full` | 100px | Botones APP, tags |

---

## 4. SOMBRAS

```css
--shadow-2: 0px 4px 12px 0px rgba(17,50,123,0.08);
--shadow-4: 0px 4px 16px 0px rgba(17,50,123,0.08);
--shadow-8: 0px 8px 20px 0px rgba(17,50,123,0.08);
--shadow-12: 0px 12px 28px 0px rgba(17,50,123,0.08);
```

---

## 5. BOTONES

| Variante | Fondo | Texto | Border |
|---|---|---|---|
| Primary | `--accent-100` (#1141cf), hover `--accent-hover` | `--black-0` (#ffffff) | — |
| Secondary | `--blue-10` (#e7ebf2) | `--blue-100` (#11327b) | — |
| Tertiary | `--black-10` (#f3f3f3) | `--blue-100` (#11327b) | — |
| Primary Disabled | `--coral-60` (#bdbebf) | `--coral-30` (#dedfdf) | — |
