#!/usr/bin/env bash
# Falla si el árbol contiene secretos, dominios internos o datos reales.
# Excepción documentada: auth.ts contiene el dominio mpl.hn como dominio
# permitido de inicio de sesión; sin él la autenticación no se entiende.
set -u

fallas=0

# --- Raíz del repositorio -------------------------------------------------
# git grep con pathspec "-- ." resuelve contra el directorio de trabajo
# actual, no contra la raíz del repo: corrido desde un subdirectorio deja
# fuera todo lo que está por encima. Y si no hay repo git en absoluto, git
# grep simplemente no encuentra nada — y eso, sin lo de abajo, se leía como
# "limpio". Fijar la raíz aquí primero, y abortar si no existe, cierra las
# dos vías.
raiz="$(git rev-parse --show-toplevel 2>&1)"
if [ $? -ne 0 ]; then
  echo "ERROR DURO: no se pudo ubicar la raíz de un repositorio git aquí." >&2
  echo "$raiz" >&2
  echo "Saneamiento: FALLO (no se pudo verificar)"
  exit 2
fi
cd "$raiz" || {
  echo "ERROR DURO: no se pudo entrar a la raíz del repositorio ($raiz)." >&2
  echo "Saneamiento: FALLO (no se pudo verificar)"
  exit 2
}

tmp_git_grep_err="$(mktemp)"
tmp_grep_err="$(mktemp)"
trap 'rm -f "$tmp_git_grep_err" "$tmp_grep_err"' EXIT

# git_grep: envoltorio de "git grep" que distingue sus tres códigos de
# salida en vez de tratarlos como un booleano con "> archivo 2>/dev/null".
#   0    -> hubo coincidencias (queda en $GREP_OUT; la función devuelve 0)
#   1    -> no hubo coincidencias (devuelve 1: limpio para esa búsqueda)
#   >=2  -> git grep no pudo ejecutarse (fuera de un repo, pathspec
#           inválido, etc.). Esto NUNCA es "limpio": se aborta todo el
#           script con fallo duro en vez de tragarse el error.
git_grep() {
  GREP_OUT="$(git grep "$@" 2>"$tmp_git_grep_err")"
  local codigo=$?
  if [ "$codigo" -ge 2 ]; then
    echo "ERROR DURO: git grep terminó con código $codigo. Argumentos: $*" >&2
    cat "$tmp_git_grep_err" >&2
    echo "Saneamiento: FALLO (no se pudo verificar)"
    exit 2
  fi
  return "$codigo"
}

# grep_plano: mismo criterio que git_grep, para los usos de grep normal
# (contra package-lock.json, que no pasa por git grep).
grep_plano() {
  GREP_OUT="$(grep "$@" 2>"$tmp_grep_err")"
  local codigo=$?
  if [ "$codigo" -ge 2 ]; then
    echo "ERROR DURO: grep terminó con código $codigo. Argumentos: $*" >&2
    cat "$tmp_grep_err" >&2
    echo "Saneamiento: FALLO (no se pudo verificar)"
    exit 2
  fi
  return "$codigo"
}

# --- Archivos que git grep nunca puede ver --------------------------------
# git grep solo recorre archivos rastreados. Un archivo nuevo sin "git add"
# —o cualquier cosa que .gitignore excluya, como .env.local— es
# estructuralmente invisible para todas las búsquedas de más abajo. Hace
# falta una compuerta aparte que no dependa de git grep.

# Archivos sin rastrear (nunca pasaron por "git add"): pueden contener
# cualquier cosa y ninguna búsqueda de este script los toca. Fallo duro: no
# hay forma de que este verificador certifique lo que no puede leer.
estado="$(git status --porcelain --untracked-files=all 2>"$tmp_git_grep_err")"
codigo=$?
if [ "$codigo" -ne 0 ]; then
  echo "ERROR DURO: git status terminó con código $codigo." >&2
  cat "$tmp_git_grep_err" >&2
  echo "Saneamiento: FALLO (no se pudo verificar)"
  exit 2
fi
sin_rastrear="$(grep '^??' <<<"$estado")"
if [ -n "$sin_rastrear" ]; then
  echo "PROHIBIDO: hay archivos sin rastrear (nunca se hizo 'git add'); git grep no los ve"
  echo "$sin_rastrear"
  fallas=1
fi

# .env.local (y variantes), *.pem, *.key están en .gitignore: aunque
# estuvieran presentes y llenos de secretos reales, ni "git grep" ni el
# chequeo de arriba los verían nunca. Comprobación directa sobre el sistema
# de archivos, ajena al índice de git.
archivos_secreto="$(find . \
  \( -path ./node_modules -o -path ./.git -o -path ./.next \) -prune -o \
  -type f \( -name '.env' -o -name '.env.local' -o -name '*.pem' -o -name '*.key' \) -print)"
if [ -n "$archivos_secreto" ]; then
  echo "PROHIBIDO: archivos de secreto presentes en el árbol (.env, .env.local, .pem o .key)"
  echo "$archivos_secreto"
  fallas=1
fi

# --- Cadenas prohibidas de coincidencia literal (fixed-strings) ----------
# package-lock.json queda excluido: sus hashes de integridad son base64 y
# casan con `eyJ` por pura estadística; se verifica aparte, más abajo, lo
# que sí importa de él.
prohibidas=(
  mplasesores.com
  supabase.co
  eyJ
  GOCSPX-
  gho_
  soportetecnico
  appsjeff
  force.com
)

for aguja in "${prohibidas[@]}"; do
  if git_grep -In --fixed-strings -- "$aguja" -- . \
      ':!scripts/verificar-saneamiento.sh' \
      ':!package-lock.json'; then
    echo "PROHIBIDO: $aguja"
    echo "$GREP_OUT"
    fallas=1
  fi
done

# lightning.force: además del literal "force.com" ya cubierto arriba, se
# vigila también la forma sin TLD (por si aparece en prosa o en JSON sin el
# ".com"). Excepción: los dominios reservados de documentación/prueba
# (.test, .invalid, .example — RFC 2606) nunca pueden ser un dominio real,
# así que un fixture como "ejemplo.lightning.force.test" no cuenta. La
# excepción se evalúa por OCURRENCIA, no por línea completa: una línea con
# un dominio de prueba y uno real en el mismo renglón se reporta igual.
if git_grep -In --fixed-strings -- "lightning.force" -- . \
    ':!scripts/verificar-saneamiento.sh' ':!package-lock.json'; then
  sufijos_permitidos=(test invalid example)
  encontrado=0
  reporte=""
  while IFS= read -r linea; do
    [ -z "$linea" ] && continue
    ocurrencias="$(grep -oE 'lightning\.force(\.[A-Za-z0-9-]+)?' <<<"$linea")"
    hay_no_permitida=0
    while IFS= read -r oc; do
      [ -z "$oc" ] && continue
      sufijo="${oc#lightning.force.}"
      permitida=0
      if [ "$sufijo" != "$oc" ]; then
        for p in "${sufijos_permitidos[@]}"; do
          [ "$sufijo" = "$p" ] && permitida=1 && break
        done
      fi
      [ "$permitida" -eq 0 ] && hay_no_permitida=1
    done <<<"$ocurrencias"
    if [ "$hay_no_permitida" -eq 1 ]; then
      reporte="${reporte}${linea}"$'\n'
      encontrado=1
    fi
  done <<<"$GREP_OUT"
  if [ "$encontrado" -eq 1 ]; then
    echo "PROHIBIDO: lightning.force"
    printf '%s' "$reporte"
    fallas=1
  fi
fi

# mpl.hn solo puede aparecer en auth.ts
if git_grep -In --fixed-strings -- "mpl.hn" -- . \
    ':!auth.ts' ':!scripts/verificar-saneamiento.sh' ':!package-lock.json'; then
  echo "PROHIBIDO: mpl.hn fuera de auth.ts"
  echo "$GREP_OUT"
  fallas=1
fi

# Identidad hondureña (####-####-#####). El patrón se ancla (no puede ir
# pegado a más dígitos, letras o guiones) para no casar por accidente dentro
# de un UUID de prueba como 'b7e6a1c2-0000-4000-8000-000000000001'.
#
# Excepciones: valores sintéticos de relleno que el árbol ya usa a
# propósito. Se comparan por VALOR casado, no por línea completa: una línea
# con una identidad de relleno y una real en el mismo renglón (por ejemplo
# un JSON de una sola línea con "titular" y "afectado") se reporta igual,
# aunque el relleno esté ahí.
#   - 0801-1990-12345: el relleno estándar del proyecto (placeholder de UI,
#     ejemplos de docs/RECLAMOS.md y la mayoría de fixtures de prueba).
#   - 0601-1990-12345 y 0801-1985-00001: en lib/reclamos/identidad.test.ts,
#     dos identidades ficticias adicionales, necesarias porque esa prueba
#     verifica cuál de dos identidades gana y no puede usar el mismo valor
#     para las dos.
# Ninguna es una identidad real.
if git_grep -InE -- '(^|[^0-9A-Za-z-])[0-9]{4}-[0-9]{4}-[0-9]{5}([^0-9A-Za-z-]|$)' -- . \
    ':!scripts/verificar-saneamiento.sh' ':!package-lock.json'; then
  identidades_permitidas=(0801-1990-12345 0601-1990-12345 0801-1985-00001)
  encontrado=0
  reporte=""
  while IFS= read -r linea; do
    [ -z "$linea" ] && continue
    valores="$(grep -oE '[0-9]{4}-[0-9]{4}-[0-9]{5}' <<<"$linea")"
    hay_no_permitido=0
    while IFS= read -r valor; do
      [ -z "$valor" ] && continue
      permitido=0
      for p in "${identidades_permitidas[@]}"; do
        [ "$valor" = "$p" ] && permitido=1 && break
      done
      [ "$permitido" -eq 0 ] && hay_no_permitido=1
    done <<<"$valores"
    if [ "$hay_no_permitido" -eq 1 ]; then
      reporte="${reporte}${linea}"$'\n'
      encontrado=1
    fi
  done <<<"$GREP_OUT"
  if [ "$encontrado" -eq 1 ]; then
    echo "PROHIBIDO: patrón de identidad hondureña"
    printf '%s' "$reporte"
    fallas=1
  fi
fi

# PENDIENTES.md anclado con la extensión: sin esto, una búsqueda insensible
# casa dentro de "dependientes", vocabulario legítimo y constante del dominio.
if git_grep -Iin -- 'PENDIENTES\.md' -- . \
    ':!scripts/verificar-saneamiento.sh' ':!package-lock.json'; then
  echo "PROHIBIDO: referencia a PENDIENTES.md"
  echo "$GREP_OUT"
  fallas=1
fi

# Claves de Resend: ancladas, para no casar con nombre_original / nombre_titular.
if git_grep -InE -- 're_[A-Za-z0-9]{16,}' -- . \
    ':!scripts/verificar-saneamiento.sh' ':!package-lock.json'; then
  echo "PROHIBIDO: clave de Resend (re_...)"
  echo "$GREP_OUT"
  fallas=1
fi

# package-lock.json: no verificamos sus cadenas por estadística de hashes,
# pero sí que todas sus URLs de resolución sean del registro público y que
# no traiga campos de autenticación de npm.
if [ -f package-lock.json ]; then
  if grep_plano -InE '"resolved":[[:space:]]*"https?://' package-lock.json; then
    fuera_de_registro="$(grep -vE '"resolved":[[:space:]]*"https://registry\.npmjs\.org/' <<<"$GREP_OUT")"
    if [ -n "$fuera_de_registro" ]; then
      echo "PROHIBIDO: package-lock.json con una URL fuera de registry.npmjs.org"
      echo "$fuera_de_registro"
      fallas=1
    fi
  fi
  if grep_plano -InE '"_auth(Token)?"' package-lock.json; then
    echo "PROHIBIDO: package-lock.json con un campo _auth/_authToken"
    echo "$GREP_OUT"
    fallas=1
  fi
fi

if [ "$fallas" -eq 0 ]; then echo "Saneamiento: limpio"; fi
exit "$fallas"
