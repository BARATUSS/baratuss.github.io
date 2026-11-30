/* ============================================================
   QR — GENERADOR PROPIO, SIN DEPENDENCIAS
   Modo byte, corrección de errores M, versiones 1 a 4.
   Alcanza para un código de 12 caracteres (V1, 21×21) hasta
   una URL corta de 62 caracteres (V4, 33×33).
   Sin CDN: funciona offline, requisito de la muestra.
   ============================================================ */
const QR = (() => {

    /* ---------- Campo de Galois GF(256) ---------- */
    const EXP = new Uint8Array(512);
    const LOG = new Uint8Array(256);
    (function () {
        let x = 1;
        for (let i = 0; i < 255; i++) {
            EXP[i] = x;
            LOG[x] = i;
            x <<= 1;
            if (x & 0x100) x ^= 0x11d;
        }
        for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
    })();

    const gmul = (a, b) => (a === 0 || b === 0) ? 0 : EXP[LOG[a] + LOG[b]];

    /* Polinomio generador de Reed-Solomon */
    function genPoly(n) {
        let g = [1];
        for (let i = 0; i < n; i++) {
            const next = new Array(g.length + 1).fill(0);
            for (let j = 0; j < g.length; j++) {
                next[j] ^= g[j];
                next[j + 1] ^= gmul(g[j], EXP[i]);
            }
            g = next;
        }
        return g;
    }

    /* Codewords de corrección de errores */
    function rsEncode(data, ecLen) {
        const gen = genPoly(ecLen);
        const res = new Uint8Array(data.length + ecLen);
        res.set(data);
        for (let i = 0; i < data.length; i++) {
            const coef = res[i];
            if (!coef) continue;
            for (let j = 0; j < gen.length; j++) res[i + j] ^= gmul(gen[j], coef);
        }
        return Array.from(res.slice(data.length));
    }

    /* ---------- Tabla de bloques para nivel M ---------- */
    const EC_M = {
        1: { ec: 10, blocks: [16] },
        2: { ec: 16, blocks: [28] },
        3: { ec: 26, blocks: [44] },
        4: { ec: 18, blocks: [32, 32] }
    };

    /* Capacidad en bytes de datos (modo byte, nivel M) */
    const DATA_CAPACITY = { 1: 14, 2: 26, 3: 42, 4: 62 };

    /* ---------- Codificación de los datos ---------- */
    function makeCodewords(text, version) {
        const bytes = Array.from(new TextEncoder().encode(text));
        const totalData = EC_M[version].blocks.reduce((a, b) => a + b, 0);
        const bits = [];

        const push = (val, len) => {
            for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
        };

        push(0b0100, 4);              // modo byte
        push(bytes.length, 8);        // longitud (V1-9)
        bytes.forEach(b => push(b, 8));

        /* Terminador */
        const capBits = totalData * 8;
        for (let i = 0; i < 4 && bits.length < capBits; i++) bits.push(0);
        /* Relleno hasta byte */
        while (bits.length % 8 !== 0) bits.push(0);

        const cw = [];
        for (let i = 0; i < bits.length; i += 8) {
            let v = 0;
            for (let j = 0; j < 8; j++) v = (v << 1) | bits[i + j];
            cw.push(v);
        }
        /* Bytes de relleno */
        const pad = [0xEC, 0x11];
        let k = 0;
        while (cw.length < totalData) cw.push(pad[k++ % 2]);

        return cw;
    }

    /* ---------- Reparto en bloques e intercalado ---------- */
    function interleave(cw, version) {
        const spec = EC_M[version];
        const blocks = [];
        let pos = 0;
        spec.blocks.forEach(len => {
            blocks.push(cw.slice(pos, pos + len));
            pos += len;
        });

        const ecs = blocks.map(b => rsEncode(b, spec.ec));
        const out = [];
        const maxData = Math.max(...spec.blocks);
        for (let i = 0; i < maxData; i++) {
            blocks.forEach(b => { if (i < b.length) out.push(b[i]); });
        }
        for (let i = 0; i < spec.ec; i++) {
            ecs.forEach(e => out.push(e[i]));
        }
        return out;
    }

    /* ---------- Construcción de la matriz ---------- */
    function buildMatrix(codewords, version, mask) {
        const size = 17 + version * 4;
        const mod = [];
        const isFunc = [];
        for (let y = 0; y < size; y++) {
            mod.push(new Array(size).fill(0));
            isFunc.push(new Array(size).fill(false));
        }

        const set = (x, y, dark) => {
            mod[y][x] = dark ? 1 : 0;
            isFunc[y][x] = true;
        };

        /* Patrones de posición */
        const finder = (cx, cy) => {
            for (let dy = -4; dy <= 4; dy++) {
                for (let dx = -4; dx <= 4; dx++) {
                    const x = cx + dx, y = cy + dy;
                    if (x < 0 || y < 0 || x >= size || y >= size) continue;
                    const d = Math.max(Math.abs(dx), Math.abs(dy));
                    set(x, y, d !== 2 && d !== 4);
                }
            }
        };
        finder(3, 3);
        finder(size - 4, 3);
        finder(3, size - 4);

        /* Patrones de sincronización */
        for (let i = 8; i < size - 8; i++) {
            const dark = i % 2 === 0;
            if (!isFunc[6][i]) set(i, 6, dark);
            if (!isFunc[i][6]) set(6, i, dark);
        }

        /* Patrón de alineación */
        if (version >= 2) {
            const c = size - 7;
            for (let dy = -2; dy <= 2; dy++) {
                for (let dx = -2; dx <= 2; dx++) {
                    const d = Math.max(Math.abs(dx), Math.abs(dy));
                    set(c + dx, c + dy, d !== 1);
                }
            }
        }

        /* Módulo oscuro fijo */
        set(8, size - 8, true);

        /* Reserva de formato */
        for (let i = 0; i < 9; i++) {
            if (!isFunc[8][i]) set(i, 8, false);
            if (!isFunc[i][8]) set(8, i, false);
        }
        for (let i = 0; i < 8; i++) {
            if (!isFunc[8][size - 1 - i]) set(size - 1 - i, 8, false);
            if (!isFunc[size - 1 - i][8]) set(8, size - 1 - i, false);
        }

        /* Colocación de datos en zigzag */
        let bitIdx = 0;
        const totalBits = codewords.length * 8;
        for (let right = size - 1; right >= 1; right -= 2) {
            if (right === 6) right = 5;
            for (let vert = 0; vert < size; vert++) {
                for (let j = 0; j < 2; j++) {
                    const x = right - j;
                    const upward = ((right + 1) & 2) === 0;
                    const y = upward ? size - 1 - vert : vert;
                    if (!isFunc[y][x] && bitIdx < totalBits) {
                        mod[y][x] = (codewords[bitIdx >>> 3] >> (7 - (bitIdx & 7))) & 1;
                        bitIdx++;
                    }
                }
            }
        }

        /* Máscara */
        const maskFn = [
            (x, y) => (x + y) % 2 === 0,
            (x, y) => y % 2 === 0,
            (x, y) => x % 3 === 0,
            (x, y) => (x + y) % 3 === 0,
            (x, y) => (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0,
            (x, y) => (x * y) % 2 + (x * y) % 3 === 0,
            (x, y) => ((x * y) % 2 + (x * y) % 3) % 2 === 0,
            (x, y) => ((x + y) % 2 + (x * y) % 3) % 2 === 0
        ];
        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                if (!isFunc[y][x] && maskFn[mask](x, y)) mod[y][x] ^= 1;
            }
        }

        /* Información de formato (nivel M = 00) */
        const data = (0b00 << 3) | mask;
        let rem = data << 10;
        for (let i = 14; i >= 10; i--) {
            if ((rem >> i) & 1) rem ^= 0x537 << (i - 10);
        }
        const fmt = ((data << 10) | rem) ^ 0x5412;
        const bitFmt = (i) => (fmt >> i) & 1;

        for (let i = 0; i <= 5; i++) set(8, i, bitFmt(i));
        set(8, 7, bitFmt(6));
        set(8, 8, bitFmt(7));
        set(7, 8, bitFmt(8));
        for (let i = 9; i < 15; i++) set(14 - i, 8, bitFmt(i));

        for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bitFmt(i));
        for (let i = 8; i < 15; i++) set(8, size - 15 + i, bitFmt(i));
        set(8, size - 8, true);

        return mod;
    }

    /* ---------- Penalización para elegir máscara ---------- */
    function penalty(m) {
        const n = m.length;
        let score = 0;

        /* Regla 1: series de 5 o más */
        for (let i = 0; i < n; i++) {
            let runH = 1, runV = 1;
            for (let j = 1; j < n; j++) {
                if (m[i][j] === m[i][j - 1]) runH++; else { if (runH >= 5) score += runH - 2; runH = 1; }
                if (m[j][i] === m[j - 1][i]) runV++; else { if (runV >= 5) score += runV - 2; runV = 1; }
            }
            if (runH >= 5) score += runH - 2;
            if (runV >= 5) score += runV - 2;
        }

        /* Regla 2: bloques 2×2 */
        for (let y = 0; y < n - 1; y++) {
            for (let x = 0; x < n - 1; x++) {
                const v = m[y][x];
                if (v === m[y][x + 1] && v === m[y + 1][x] && v === m[y + 1][x + 1]) score += 3;
            }
        }

        /* Regla 3: proporción de oscuros */
        let dark = 0;
        for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) dark += m[y][x];
        const ratio = dark * 100 / (n * n);
        score += Math.floor(Math.abs(ratio - 50) / 5) * 10;

        return score;
    }

    /* ---------- API ---------- */
    function make(text) {
        /* Elegir la versión más chica que alcance */
        let version = 0;
        for (let v = 1; v <= 4; v++) {
            if (new TextEncoder().encode(text).length <= DATA_CAPACITY[v]) { version = v; break; }
        }
        if (!version) throw new Error('El texto es demasiado largo para el QR (máx. 62 caracteres)');

        const cw = interleave(makeCodewords(text, version), version);

        let best = null, bestScore = Infinity;
        for (let mask = 0; mask < 8; mask++) {
            const m = buildMatrix(cw, version, mask);
            const s = penalty(m);
            if (s < bestScore) { bestScore = s; best = m; }
        }
        return best;
    }

    /* SVG escalable (se imprime nítido en la térmica) */
    function svg(text, sizePx, quiet) {
        const m = make(text);
        const n = m.length;
        const q = quiet === undefined ? 4 : quiet;
        const total = n + q * 2;
        const box = sizePx / total;

        let d = '';
        for (let y = 0; y < n; y++) {
            for (let x = 0; x < n; x++) {
                if (m[y][x]) d += `M${(x + q) * box} ${(y + q) * box}h${box}v${box}h-${box}z`;
            }
        }
        return `<svg xmlns="http://www.w3.org/2000/svg" width="${sizePx}" height="${sizePx}" viewBox="0 0 ${sizePx} ${sizePx}" shape-rendering="crispEdges">`
            + `<rect width="${sizePx}" height="${sizePx}" fill="#fff"/>`
            + `<path d="${d}" fill="#000"/></svg>`;
    }

    /* Solo la matriz, para pruebas */
    function matrix(text, forceVersion, forceMask) {
        const version = forceVersion || (() => {
            for (let v = 1; v <= 4; v++) if (new TextEncoder().encode(text).length <= DATA_CAPACITY[v]) return v;
            return 4;
        })();
        const cw = interleave(makeCodewords(text, version), version);
        return buildMatrix(cw, version, forceMask === undefined ? 0 : forceMask);
    }

    return { make, svg, matrix, capacity: DATA_CAPACITY, _dbg: { makeCodewords, interleave, EC_M } };
})();

if (typeof module !== 'undefined') module.exports = QR;
