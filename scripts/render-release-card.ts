import { writeFile, readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { render } from 'takumi-js'
import path from 'node:path'

/**
 * Spot of the cow, in pixels.
 */
interface Spot {
  /**
   * Average distance from the center to the edge.
   */
  radius: number

  /**
   * Center from the left edge of the card.
   */
  x: number

  /**
   * Center from the top edge of the card.
   */
  y: number
}

/**
 * Area of the card that the spots stay out of, in pixels.
 */
interface Area {
  /**
   * Bottom edge.
   */
  bottom: number

  /**
   * Right edge.
   */
  right: number

  /**
   * Left edge.
   */
  left: number

  /**
   * Top edge.
   */
  top: number
}

/**
 * Size of the card in CSS pixels. Social networks show 16:9 without a crop.
 */
const WIDTH = 1200
const HEIGHT = 675

/**
 * Pixels of the image for each CSS pixel.
 */
const PIXEL_RATIO = 2

/**
 * Looks of the card. Releases take them in turn, so two in a row differ.
 */
const LOOKS = ['lime', 'dark', 'light']

/**
 * Points on the edge of a spot, enough for its curves to look smooth.
 */
const SPOT_POINTS = 24

/**
 * Attempts to find a free place for a spot. More of them fill the card tighter.
 */
const SPOT_ATTEMPTS = 600

/**
 * Space between two spots and around the reserved areas, in pixels.
 */
const SPOT_GAP = 18

/**
 * Areas of the wordmark, the text and the logo.
 */
const RESERVED: Area[] = [
  { bottom: 155, right: 370, left: 70, top: 62 },
  { bottom: 615, right: 870, left: 70, top: 415 },
  { bottom: 600, right: 1130, left: 850, top: 405 },
]

/**
 * Color token in a fill, such as `var(--color-content-primary)`, with an
 * optional fallback color: `var(--color-content-primary, #16171b)`.
 */
const TOKEN_PATTERN = /var\((?<token>--[\w-]+)(?:,[^)]*)?\)/gu

/**
 * Layout of the card. Colors come from the tokens of `@mootant/design`.
 */
const STYLES = `
  .card {
    position: relative;
    display: flex;
    inline-size: 100%;
    block-size: 100%;
    font-family: Sora;
    color: var(--color-content-primary);
    background: var(--color-background-primary);
  }

  .lime {
    --color-background-primary: var(--color-background-brand);
    --color-content-primary: var(--color-content-on-brand);
    --spot: oklch(81% 0.2 125.57deg);
    --dot: oklch(98.5% 0.0083 91.48deg);
  }

  .dark {
    --spot: oklch(27% 0.0081 274.52deg);
    --dot: var(--color-background-brand);
  }

  .light {
    --spot: oklch(89% 0.0113 89.73deg);
    --dot: var(--color-background-brand);
  }

  .spots {
    position: absolute;
    inset: 0;
    color: var(--spot);
  }

  .text {
    position: relative;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    inline-size: 860px;
    padding-block: 72px;
    padding-inline-start: 80px;
  }

  .wordmark {
    display: grid;
    inline-size: 280px;
  }

  .version {
    margin-inline-start: -2px;
    font-size: 104px;
    font-weight: 700;
    line-height: 1;
    letter-spacing: -0.02em;
    white-space: pre;
    text-fit: shrink;
  }

  .headline {
    margin-block-start: 20px;
    font-size: 36px;
    font-weight: 700;
    line-height: 1.3;
    white-space: pre;
    text-fit: shrink;
  }

  .logo {
    position: absolute;
    inset-block-end: 82px;
    inset-inline-end: 80px;
    display: grid;
    inline-size: 260px;
  }

  .layer {
    display: flex;
    grid-area: 1 / 1;
  }

  .layer svg {
    inline-size: 100%;
  }
`

let [postPath] = process.argv.slice(2)
if (!postPath) {
  throw new Error('Pass the file with the text of the release post.')
}
let { name, dir } = path.parse(postPath)
let card = await renderCard(await readFile(postPath, 'utf8'))
await writeFile(path.join(dir, `${name}.png`), card)

/**
 * Draws the card of a release with the version and the first change of its
 * post. A post without them breaks its prompt, so it must not be published.
 *
 * @param post - Text of the release post.
 * @returns PNG image.
 * @throws {Error} If the post has no version or no list of changes.
 */
async function renderCard(post: string): Promise<Uint8Array> {
  let version = /^Mootant (?<name>v(?<major>\d+)\.(?<minor>\d+)\.\d+)/u.exec(
    post,
  )
  let change = /^- (?<text>.+)$/mu.exec(post)
  if (!version || !change) {
    throw new Error(`No version or no list of changes in the post:\n${post}`)
  }

  let major = Number(version.groups!['major'])
  let minor = Number(version.groups!['minor'])
  let look = LOOKS[(major + minor) % LOOKS.length]!
  let spots = drawSpots(createRandom(major * 1000 + minor))
  let [colors, wordmark, logo] = await Promise.all([
    readFile(getDesignPath('styles/colors.css'), 'utf8'),
    readFile(getDesignPath('branding/wordmark.svg'), 'utf8'),
    readFile(getDesignPath('branding/logo.svg'), 'utf8'),
  ])

  return render(
    `
      <div class="card ${look}" data-theme="${look === 'dark' ? 'dark' : 'light'}">
        <div class="spots">${spots}</div>
        <div class="text">
          <div class="wordmark">${getLayers(wordmark)}</div>
          <div>
            <div class="version">${version.groups!['name']}</div>
            <div class="headline">${escapeHtml(change.groups!['text']!)}</div>
          </div>
        </div>
        <div class="logo">${getLayers(logo)}</div>
      </div>
    `,
    {
      fonts: [
        {
          data: () => readFile(getDesignPath('fonts/sora-bold.woff2')),
          name: 'Sora',
          weight: 700,
        },
      ],
      css: [colors.replaceAll(/color-scheme:[^;]+;/gu, ''), STYLES],
      devicePixelRatio: PIXEL_RATIO,
      height: HEIGHT * PIXEL_RATIO,
      width: WIDTH * PIXEL_RATIO,
    },
  )
}

/**
 * Draws a spot with a wavy edge.
 *
 * @param spot - Center and size of the spot.
 * @param random - Generator of numbers from 0 up to 1.
 * @returns Path data of the spot.
 */
function drawSpot({ radius, x, y }: Spot, random: () => number): string {
  let waves = [2, 3, 5].map(count => ({
    height: (0.12 + random() * 0.2) / Math.sqrt(count),
    shift: random() * Math.PI * 2,
    count,
  }))
  let points = Array.from<unknown, [number, number]>(
    { length: SPOT_POINTS },
    (_, index) => {
      let angle = (index / SPOT_POINTS) * Math.PI * 2
      let distance = radius * 0.9
      for (let { height, shift, count } of waves) {
        distance += radius * height * Math.sin(angle * count + shift)
      }
      return [x + Math.cos(angle) * distance, y + Math.sin(angle) * distance]
    },
  )
  let middles = points.map(([left, top], index) => {
    let [nextLeft, nextTop] = points[(index + 1) % SPOT_POINTS]!
    return `${((left + nextLeft) / 2).toFixed(1)} ${((top + nextTop) / 2).toFixed(1)}`
  })
  let curves = points.map(
    ([left, top], index) =>
      `Q${left.toFixed(1)} ${top.toFixed(1)} ${middles[index]}`,
  )
  return `M${middles.at(-1)}${curves.join('')}Z`
}

/**
 * Draws the spots of a cow over the card, around the text and the logo. Large
 * spots come first and small ones fill the space between them.
 *
 * @param random - Generator of numbers from 0 up to 1.
 * @returns Markup of the SVG image.
 */
function drawSpots(random: () => number): string {
  let spots: Spot[] = []
  for (let attempt = 0; attempt < SPOT_ATTEMPTS; attempt++) {
    let radius = 24 + 130 * (1 - attempt / SPOT_ATTEMPTS) ** 2
    let y = random() * (HEIGHT + radius) - radius / 2
    let x = random() * (WIDTH + radius) - radius / 2
    let isFree =
      RESERVED.every(({ bottom, right, left, top }) => {
        let across = Math.max(left - x, x - right, 0)
        let down = Math.max(top - y, y - bottom, 0)
        return Math.hypot(across, down) > radius + SPOT_GAP
      }) &&
      spots.every(
        spot =>
          Math.hypot(spot.x - x, spot.y - y) > spot.radius + radius + SPOT_GAP,
      )
    if (isFree) {
      spots.push({ radius, x, y })
    }
  }
  return `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${HEIGHT}" width="${WIDTH}" height="${HEIGHT}">
      <path fill="currentColor" d="${spots.map(spot => drawSpot(spot, random)).join('')}" />
    </svg>
  `
}

/**
 * Splits an SVG image of `@mootant/design` into layers, one for each color
 * token its paths are filled with. Takumi draws an SVG image without the style
 * sheets, so a token in a fill would come out in its fallback color. In its
 * layer, a path fills with `currentColor`, and the layer takes the token as its
 * color. The lime token takes the color of the dot, which has to stand out on a
 * lime card too.
 *
 * @param source - Markup of the SVG image.
 * @returns Markup of the layers, from the bottom one up.
 */
function getLayers(source: string): string {
  let svg = source.slice(source.indexOf('<svg'), source.indexOf('</svg>') + 6)
  let names = new Set(
    Array.from(svg.matchAll(TOKEN_PATTERN), match => match.groups!['token']!),
  )
  return [...names]
    .map(token => {
      let layer = svg.replaceAll(TOKEN_PATTERN, (_, other: string) =>
        other === token ? 'currentColor' : 'none',
      )
      let color = token === '--color-background-brand' ? '--dot' : token
      return `<div class="layer" style="color: var(${color})">${layer}</div>`
    })
    .join('')
}

/**
 * Creates a generator of numbers that gives the same sequence for a seed
 * (Mulberry32), so a release always gets the same spots.
 *
 * @param seed - Whole number to start from.
 * @returns Function that gives the next number from 0 up to 1.
 */
function createRandom(seed: number): () => number {
  let state = seed
  return () => {
    state = (state + 0x6d_2b_79_f5) | 0
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state)
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32
  }
}

/**
 * Escapes the characters of a text that HTML gives a meaning to.
 *
 * @param text - Text of the card.
 * @returns Text that is safe inside an HTML element.
 */
function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
}

/**
 * Finds a file of `@mootant/design`.
 *
 * @param file - Path of the file in the package.
 * @returns Path of the file on the disk.
 */
function getDesignPath(file: string): string {
  return fileURLToPath(import.meta.resolve(`@mootant/design/${file}`))
}
