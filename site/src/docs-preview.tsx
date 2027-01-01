import {
  Column, NavigationBar, Paint, Pressable, RichText, Row, Text, View, component, createApp, signal,
  type Children, type Inline,
} from '@kinyo/ui';
import { layoutText } from 'motmot-text';
import { codeSpans } from './code-syntax';
import { Pen, mono, palettes, sans, tokens, type Palette } from './design';
import { docsDirectory } from './docs-directory';
import { dotMark } from './lab';
import { en, locale, switchLanguage, t } from './locale';
import { quickstart } from './quickstart-copy';
import { stripCapacity } from './scroll';
import { Bookmark } from './lesson/bookmark';

declare const LESSON_SOURCE: Record<string, string>;

const root = new URL('../', location.href);
const standalone = location.protocol === 'file:';
const official = (path: string) => {
  const url = new URL(standalone ? 'index.html' : '.', root);
  url.searchParams.set('lang', en ? 'en' : 'zh');
  url.hash = '/' + path;
  location.assign(url.href);
};
function download(file: string) {
  const link = document.createElement('a');
  link.href = new URL(file, root).href;
  link.download = file;
  link.click();
}
const canvas = document.querySelector<HTMLCanvasElement>('#docs-preview')!;
const navCanvas = document.querySelector<HTMLCanvasElement>('#docs-navigation')!;
const scrollWindow = document.querySelector<HTMLDivElement>('#docs-window')!;
const spacer = document.querySelector<HTMLDivElement>('#docs-height')!;
document.documentElement.lang = locale;
canvas.setAttribute('aria-label', t('新版 Kinyo 文档预览', 'Kinyo native docs preview'));
navCanvas.setAttribute('aria-label', t('官网导航', 'Site navigation'));

const viewport = () => ({ width: innerWidth, height: document.documentElement.clientHeight, ratio: devicePixelRatio || 1 });
const isMobile = (width: number) => width < (en ? 1030 : 920);
const barHeight = (width: number) => isMobile(width) ? 65 : 78;
const size = signal(viewport());
const dark = signal(matchMedia('(prefers-color-scheme: dark)').matches);
const scrolled = signal(false);
const directoryOpen = signal(false);
const navOpen = signal(false);
const strip = signal({ top: 0, height: stripCapacity(size.value.width, size.value.ratio, size.value.height) });
const app = createApp(canvas, { width: size.value.width, height: strip.value.height, pixelRatio: size.value.ratio });
const nav = createApp(navCanvas, { width: size.value.width, height: barHeight(size.value.width), pixelRatio: size.value.ratio });

const space = (height: number) => <View height={height} flexShrink={0} />;
type LabelProps = {
  value: string; size?: number; height?: number; weight?: number; color: string;
  center?: boolean; heading?: boolean; width?: number; selectable?: boolean;
};
function Label({ value, size = 15, height = 25, weight = 400, color, center, heading, width, selectable }: LabelProps) {
  return <Text width={width} height={height} flexShrink={0} selectable={selectable}
    semantics={heading ? { role: 'heading' } : undefined}
    style={{ fontSize: size, fontWeight: weight, fontFamily: sans, lineHeight: height, color,
      textAlign: center ? 'center' : 'left' }}>{value}</Text>;
}
const Paragraph = ({ value, p }: { value: string; p: Palette }) =>
  <Text flexShrink={0} selectable style={{ fontSize: 15, fontFamily: sans, lineHeight: 25, color: p.body }}>{value}</Text>;
const Rule = ({ p }: { p: Palette }) => <View height={1} flexShrink={0} style={{ backgroundColor: p.line }} />;

type ControlProps = { label: string; run: () => void; width: number; height: number; p: Palette;
  look?: 'primary' | 'secondary' | 'ink' | 'text'; icon?: string; size?: number; weight?: number; align?: 'left' | 'center'; active?: boolean; accent?: boolean; inset?: number };
const ActionButton = component<ControlProps>(({ signal }) => {
  const hover = signal(false);
  return ({ label, run, width, height, p, look = 'secondary', icon, size = 15, weight = 600, align = 'center', active, accent, inset = 14 }) => {
    const fg = look === 'text' ? active || accent ? p.accent : p.body : look === 'primary' ? '#fff' : look === 'ink' ? p.bg : p.ink;
    const bg = look === 'text' ? active ? p.pale : hover.value ? p.soft : 'transparent'
      : look === 'ink' ? p.ink : look === 'primary' ? '#163fff' : p.surface;
    const edge = look === 'secondary' ? p.line : 'transparent';
    return <Pressable width={width} height={height} flexShrink={0} label={label} onClick={run}
      onHoverChange={value => { hover.value = value; }}
      style={{ backgroundColor: bg, borderColor: edge, borderRadius: height >= 42 ? 10 : 9, borderWidth: look === 'secondary' ? 1 : 0 }}>
      <Row alignItems="center" width={width - (look === 'secondary' ? 2 : 0)} height={height - (look === 'secondary' ? 2 : 0)}
        paddingLeft={align === 'left' ? inset : 0}>
        <Label value={label} color={fg} size={size} weight={weight} height={height - (look === 'secondary' ? 2 : 0)}
          width={width - (look === 'secondary' ? 2 : 0) - (icon ? 29 : 0) - (align === 'left' ? inset : 0)} center={align === 'center'} />
        {icon && <Paint width={28} height={height} render={({ ctx }) => {
          const pen = new Pen(ctx as CanvasRenderingContext2D, p, {x: -1, y: -1}, height);
          if (icon === 'arrow') pen.arrow(6, height / 2, 0, fg);
          else pen.icon(icon, 9, height / 2, fg, 16);
        }} />}
      </Row>
    </Pressable>;
  };
});

const CodeBlock = component<{ source: string; file: string; width: number; p: Palette }>(({ signal, onCleanup }) => {
  const copied = signal(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let alive = true;
  onCleanup(() => { alive = false; clearTimeout(timer); });
  return ({ source, file, width, p }) => {
    const size = width < 580 ? 12 : 14;
    const textWidth = Math.max(1, width - 42);
    const block = layoutText(source, { width: textWidth, wrap: 'code', lineHeight: 23,
      measure: text => app.measureText(text, '420 ' + size + 'pr ' + mono) });
    const spans = codeSpans(source, file);
    const rows = block.lines.map((line) => {
      const runs: Inline[] = spans.length
        ? spans.filter(span => span.start < line.end && span.end > line.start).map(span => ({
          text: source.slice(Math.max(line.start, span.start), Math.min(line.end, span.end)),
          color: span.color,
        }))
        : [{ text: line.text, color: '#f4f2eb' }];
      return <RichText key={line.start} style={{ fontFamily: mono, fontWeight: 420, fontSize: size, lineHeight: 23 }}
        width={textWidth + 1} height={23} flexShrink={0} runs={runs} semantics={{ role: 'code', name: line.text }} />;
    });
    const copy = async () => {
      try {
        await navigator.clipboard.writeText(source);
        if (!alive) return;
        copied.value = true;
        clearTimeout(timer);
        timer = setTimeout(() => { copied.value = false; }, 1500);
      } catch {
        // The source remains selectable on browsers that deny clipboard access.
      }
    };
    const copyLabel = copied.value ? t('已复制', 'Copied') : t('复制', 'Copy');
    const copyName = copied.value ? copyLabel : t('复制代码', 'Copy code');
    return <Column flexShrink={0} width={width} height={block.height + 85} style={{ backgroundColor: '#212220', borderRadius: 14, overflow: 'hidden' }}>
      <Row height={52} width={width} flexShrink={0} paddingLeft={22} paddingRight={12} alignItems="center" justifyContent="space-between">
        <Text style={{fontFamily: mono, fontSize: 13, fontWeight: 450, lineHeight: 36, color: '#c5c7bf'}} height={36}>{file}</Text>
        <Pressable width={88} height={36} label={copyName} onClick={copy}>
          <Paint width={88} height={36} render={({ ctx }) => {
            const g = new Pen(ctx as CanvasRenderingContext2D, p, { x: -1, y: -1 }, 36);
            g.icon('copy', 28, 18, '#c5c7bf', 16);
            g.text(copyLabel, 47, 18, 13, '#c5c7bf', 450);
          }} />
        </Pressable>
      </Row>
      <View height={1} flexShrink={0} style={{ backgroundColor: '#3e403b' }} />
      <Column paddingLeft={21} paddingTop={13.5} flexShrink={0} height={block.height + 32}>{rows}</Column>
    </Column>;
  };
});

function Quickstart({ p, width, mobile }: { p: Palette; width: number; mobile: boolean }) {
  const paragraph = (value: string) => <Paragraph value={value} p={p} />;
  const heading = (value: string, gap: number) => [
    space(gap), <Label key={value} value={value} color={p.ink} size={21} weight={680} heading height={30} />, space(9.5),
  ];
  const code = (file: string, source: string, before: number) => [
    space(before), <CodeBlock key={file} width={width} p={p} file={file} source={source} />, space(19.5),
  ];
  const stacked = width < 440;
  const downloadWidth = stacked ? width : 210;
  const buttons = [
    <ActionButton key="starter" width={downloadWidth} height={50} p={p} label={quickstart.starter}
      look="primary" icon="arrow" run={() => download('kinyo-starter.zip')} />,
    <ActionButton key="skill" width={downloadWidth} height={50} p={p} label={quickstart.skill}
      icon="arrow" run={() => download('kinyo-skill.zip')} />,
  ];
  return <Column width={width} flexShrink={0} paddingTop={mobile ? 16 : 44}>
    <Label value={quickstart.title} size={width < 500 ? 26 : 36} height={40} weight={680} color={p.ink} heading />
    {space(15.5)}
    {paragraph(quickstart.intro)}
    {space(11.5)}
    <Column width={width} height={104} flexShrink={0} style={{ backgroundColor: p.soft, borderRadius: 14 }}
      alignItems="center" justifyContent="center">
      <View width={Math.min(280, width)} height={56}>
        <Bookmark save={t('收藏', 'Save')} saved={t('已收藏', 'Saved')} />
      </View>
    </Column>
    {space(22)}
    {stacked ? <Column gap={10} height={110} flexShrink={0}>{buttons}</Column>
      : <Row gap={12} height={50} flexShrink={0}>{buttons}</Row>}
    {heading(quickstart.runTitle, 29)}
    {paragraph(quickstart.runIntro)}
    {code('Terminal', 'npm install\nnpm run dev:first', 11.5)}
    {paragraph(quickstart.runInstructions)}
    {heading(quickstart.stateTitle, 16.5)}
    {paragraph(quickstart.stateIntro)}
    {code('bookmark.tsx', LESSON_SOURCE['bookmark.tsx'], 13.5)}
    {paragraph(quickstart.tryColors)}
    {space(7)}
    {paragraph(quickstart.spacing)}
    {heading(quickstart.mountTitle, 16.5)}
    {paragraph(quickstart.mountIntro)}
    {code('first.tsx', LESSON_SOURCE['first.tsx'], 13.5)}
    {paragraph(quickstart.build)}
    {heading(quickstart.aiTitle, 16.5)}
    {paragraph(quickstart.aiIntro)}
    {code('Codex', quickstart.prompt, 11.5)}
    {space(8.5)}
    <ActionButton width={Math.min(width, 240)} height={50} p={p} look="primary" icon="arrow" label={quickstart.next}
      run={() => official('docs/component')} />
    {space(26)}
    <Row justifyContent="end" width={width} height={50} flexShrink={0}>
      <ActionButton width={174} height={50} p={p} icon="arrow" label={t('组件与布局', 'Components')}
        run={() => official('docs/component')} />
    </Row>
    {space(42)}
  </Column>;
}

const showChapter = (path: string) => {
  if (path === 'quickstart') scrollTo(0, 0);
  else official('docs/' + path);
};
const Menu = component<{ p: Palette; mobile: boolean; width: number }>(() => {
  const expanded = directoryOpen;
  return ({ p, mobile, width }) => {
    if (!mobile) return <Column width={190} paddingTop={42} flexShrink={0}>
      {docsDirectory.map(group => <Column key={group.title} paddingBottom={19}>
        <View paddingLeft={14}><Label value={group.title} color={p.muted} size={13} weight={600} height={20} /></View>
        {space(10)}
        {group.entries.map(({ path, label }) => <Column key={path} height={40} flexShrink={0}>
          <ActionButton width={190} height={38} p={p} label={label} look="text" align="left" active={path === 'quickstart'}
            size={15} weight={path === 'quickstart' ? 610 : 450} run={() => showChapter(path)} />
        </Column>)}
      </Column>)}
    </Column>;
    return <Column width={width} flexShrink={0} paddingTop={12}>
      <Row width={width} height={42} flexShrink={0} justifyContent="space-between">
        <ActionButton width={102} height={42} p={p} label={t('互动教程', 'Tutorial')} look="text" align="left"
          size={15} weight={570} accent inset={0} run={() => official('docs/start')} />
        {width > 350 && <Label value={'/  ' + t('第一个组件', 'First component')} color={p.muted} width={width - 214} size={14} height={42} />}
        <ActionButton width={112} height={42} p={p} label={expanded.value ? t('收起目录', 'Close menu') : t('章节目录', 'Contents')}
          look="text" icon={expanded.value ? 'close' : 'menu'} size={14} weight={560}
          run={() => { expanded.value = !expanded.value; void refreshHeight(); }} />
      </Row>
      {space(8)}
      <Rule p={p} />
      {expanded.value && <Column paddingTop={18}>
        {docsDirectory.map(group => {
          const rows: Children[][] = [[]];
          let span = 0;
          for (const { path, label } of group.entries) {
            const w = Math.min(width, app.measureText(label, '530 14pr ' + sans) + 19);
            if (span && span + w > width) { rows.push([]); span = 0; }
            rows[rows.length - 1].push(
              <ActionButton key={path} width={w} height={35} p={p} label={label} size={14} weight={510}
                look={path === 'quickstart' ? 'ink' : 'secondary'} run={() => {
                  expanded.value = false;
                  showChapter(path);
                  void refreshHeight();
                }} />
            );
            span += w + 7;
          }
          return <Column key={group.title} paddingBottom={24}>
            <Label value={group.title} color={p.muted} size={13} weight={560} height={20} />
            {rows.map((children, i) => <Row key={i} width={width} height={44} gap={7} flexShrink={0}>{children}</Row>)}
          </Column>;
        })}
      </Column>}
    </Column>;
  };
});

const pages = [
  ['home', t('首页', 'Home')], ['2d', 'Kinyo 2D'], ['3d', 'Kinyo 3D'], ['docs', t('文档', 'Docs')],
  ['components', t('组件库', 'Components')], ['examples', t('示例', 'Examples')], ['experiments', t('实验', 'Labs')],
] as const;
const SiteHeader = component<{ width: number; inner: number; mobile: boolean; p: Palette; dark: boolean; scrolled: boolean; toggle: () => void }>(() => {
  const expanded = navOpen;
  return ({ width, inner, mobile, p, dark, scrolled, toggle }) => {
    const height = mobile ? 65 : 78;
    const x = Math.round((width - inner) / 2);
    const languageX = x + inner - (mobile ? 109 : 191);
    const labX = x + (mobile ? (inner < 301 ? 114 : 126) : inner < (en ? 1118 : 1000) ? Math.round((inner + 24) / 12) : 139);
    const labW = mobile || inner < (en ? 1020 : 950) ? 29 : 119;
    const symbol = !mobile && inner < (en ? 1118 : 1000);
    const place = (children: Children, left: number, top: number, w: number, h: number) =>
      <View width={w} height={h} style={{ position: 'absolute', left, top }}>{children}</View>;
    const icon = (label: string, shape: string, left: number, run: () => void) => place(
      <Pressable label={label} onClick={run} width={36} height={36}>
        <Paint width={36} height={36} render={({ ctx }) => {
          const g = new Pen(ctx as CanvasRenderingContext2D, p, { x: -1, y: -1 }, 36);
          g.icon(shape, 18, 18, p.ink, 20);
        }} />
      </Pressable>, left, height / 2 - 18, 36, 36);
    const ranges = en ? [70, 100, 100, 62, 118, 94, 66] : [64, 100, 100, 62, 80, 62, 62];
    const full = ranges.reduce((sum, value) => sum + value, 0);
    const available = Math.max(0, Math.min(full, languageX - 38 - labX - labW - 15));
    const navLeft = Math.max(labX + labW + 15, Math.min((width - available) / 2, languageX - 38 - available));
    return <Column width={width} flexShrink={0}>
      <View key="header" width={width} height={height} flexShrink={0} style={{ backgroundColor: p.bg }}>
        {place(<Pressable width={symbol ? 48 : 123} height={44} label="Kinyo" onClick={() => official('home')}>
          <Paint height={44} width={symbol ? 48 : 123} render={({ ctx }) => {
            const g = new Pen(ctx as CanvasRenderingContext2D, p, { x: -1, y: -1 }, 44);
            if (!symbol) g.logo(0, 22);
            else for (let i = 0; i < 3; i++) {
              const start = 12 * i;
              ctx.beginPath(); ctx.moveTo(start, 35); ctx.lineTo(start + 8, 9);
              ctx.lineTo(start + 17, 9); ctx.lineTo(start + 9, 35); ctx.closePath();
              ctx.fillStyle = p.ink; ctx.fill();
            }
          }} />
        </Pressable>, x, height / 2 - 22, symbol ? 48 : 123, 44)}
        {place(<Pressable label="Canvas Lab" width={labW} height={32} onClick={() => official('experiments')}
          style={{ backgroundColor: p.soft, borderRadius: 9 }}>
          <Paint width={labW} height={32} render={({ctx}) => {
            const g = new Pen(ctx as CanvasRenderingContext2D, p, {x: -1, y: -1}, 32);
            dotMark(g, labW === 29 ? 14.5 : 17, 16, p.ink);
            if (labW > 30) g.text('Canvas Lab', 32, 16.5, 13, p.ink, 610);
          }} />
        </Pressable>, labX, height / 2 - 16, labW, 32)}
        {!mobile && available > 0 && place(<NavigationBar value="docs" options={pages.map(([value, label]) => ({ value, label }))}
          width={available} height={height} expanded itemWidths={ranges.map(w => w * available / full)}
          center={available / 2} background={p.bg} theme={{ ...tokens(p), font: '560 15px ' + sans }}
          onChange={value => { if (value !== 'docs') official(value); else scrollTo(0, 0); }} />,
          navLeft, 0, available, height)}
        {(!mobile || scrolled) && place(<Rule p={p} />, 0, height - 1, width, 1)}
        {place(<ActionButton label={t('EN', '中文')} width={38} height={30} p={p} size={12} run={switchLanguage} />,
          languageX - 19, height / 2 - 15, 38, 30)}
        {icon(t('切换主题', 'Toggle theme'), dark ? 'sun' : 'moon', x + inner - (mobile ? 80 : 161), toggle)}
        {mobile
          ? icon(t('菜单', 'Menu'), expanded.value ? 'close' : 'menu', x + inner - 34, () => { expanded.value = !expanded.value; resizeNav(); })
          : place(<ActionButton look="ink" label="GitHub" width={105} height={36} p={p} icon="arrow"
            run={() => location.assign('https://github.com/yamiyang/kinyo')} />, x + inner - 105, height / 2 - 18, 105, 36)}
      </View>
      {mobile && expanded.value && <Column key="menu" paddingLeft={x} width={width} flexShrink={0}
        style={{ backgroundColor: p.surface }}>{
          pages.map(([path, label]) => <ActionButton key={path} p={p} width={inner} height={38} label={label}
            look="text" align="left" active={path === 'docs'} run={() => {
              expanded.value = false;
              resizeNav();
              if (path !== 'docs') official(path);
            }} />)
        }<ActionButton p={p} width={inner} height={38} label="GitHub" look="text" align="left"
          run={() => location.assign('https://github.com/yamiyang/kinyo')} /></Column>}
    </Column>;
  };
});

function innerWidthFor(width: number) {
  return Math.min(1180, Math.floor(width - (isMobile(width) ? 40 : Math.max(92, width * 0.13))));
}

const Navigation = component(() => () => {
  const { width } = size.value;
  return <SiteHeader width={width} inner={innerWidthFor(width)} mobile={isMobile(width)}
    p={palettes[Number(dark.value)]} dark={dark.value} scrolled={scrolled.value} toggle={() => dark.update(value => !value)} />;
});

const Preview = component(() => () => {
  const { width } = size.value;
  const { top, height } = strip.value;
  const mobile = isMobile(width);
  const inner = innerWidthFor(width);
  const p = palettes[Number(dark.value)];
  return <View width={width} height={height} style={{ backgroundColor: p.bg, overflow: 'hidden' }}>
    <Column testId="preview-content" width={width} alignItems="center" flexShrink={0}
      style={{ position: 'absolute', top: -top, left: 0 }}>
      {space(barHeight(width))}
      {mobile
        ? <Column width={inner} flexShrink={0}>
          <Menu p={p} mobile width={inner} />
          <Quickstart p={p} width={inner} mobile />
        </Column>
        : <Row width={inner} gap={46} alignItems="start" flexShrink={0}>
          <Menu p={p} mobile={false} width={190} />
          <Quickstart p={p} width={inner - 236} mobile={false} />
        </Row>}
      <Column width={inner} height={85} flexShrink={0}>
        <Rule p={p} />
        <Row width={inner} height={78} alignItems="center" justifyContent="space-between">
          <Text style={{ fontFamily: mono, fontSize: 12, color: p.muted }}>
            {t('Kinyo  /  文档预览', 'Kinyo  /  Docs preview')}
          </Text>
          <ActionButton p={p} width={104} height={42} look="text" label={t('回到顶部', 'Back to top')}
            run={() => scrollTo(0, 0)} />
        </Row>
      </Column>
    </Column>
  </View>;
});

function resizeNav() {
  const { width, ratio } = size.value;
  const h = barHeight(width) + (navOpen.value && isMobile(width) ? 8 * 38 : 0);
  nav.resize(width, h, ratio);
}

let alive = true;
let pageHeight = size.value.height;
let frame: number | undefined;
let revision = 0;
let moves = 0;
function syncStrip(resize = false) {
  const { width, height: visible, ratio } = size.value;
  const height = Math.min(pageHeight, stripCapacity(width, ratio, visible));
  const y = scrollY;
  scrolled.value = y > 0;
  const previous = strip.value;
  const margin = Math.min(90, (height - visible) / 5);
  if (!resize && previous.height === height && previous.top + height <= pageHeight &&
    (previous.top === 0 || y >= previous.top + margin) &&
    (previous.top + height === pageHeight || y + visible <= previous.top + height - margin)) return;

  const top = Math.max(0, Math.min(pageHeight - height, Math.round(y - (height - visible) * 0.4)));
  const current = ++revision;
  strip.value = { top, height };
  moves++;
  app.resize(width, height, ratio);
  void app.flush().then(() => {
    // Move the canvas and its accessibility mirror together.
    if (alive && current === revision) scrollWindow.style.top = top + 'px';
  });
}

async function refreshHeight(resize = false) {
  await app.flush();
  if (!alive) return;
  const length = Math.ceil(app.find('preview-content')?.measure()?.height ?? size.value.height);
  pageHeight = Math.max(length, size.value.height);
  spacer.style.height = pageHeight + 'px';
  syncStrip(resize);
}
function scroll() {
  if (frame !== undefined) return;
  frame = requestAnimationFrame(() => {
    frame = undefined;
    if (alive) syncStrip();
  });
}
function updateViewport() {
  size.value = viewport();
  app.resize(size.value.width, strip.value.height, size.value.ratio);
  resizeNav();
  void refreshHeight(true);
}
function cleanup(event: PageTransitionEvent) {
  if (event.persisted) return;
  alive = false;
  window.removeEventListener('scroll', scroll);
  window.removeEventListener('resize', updateViewport);
  window.removeEventListener('pagehide', cleanup);
  if (frame !== undefined) cancelAnimationFrame(frame);
  app.unmount();
  nav.unmount();
  [size, dark, scrolled, directoryOpen, navOpen, strip].forEach(value => value.dispose());
}

nav.render(<Navigation />);
app.render(<Preview />);
void refreshHeight();
window.addEventListener('resize', updateViewport);
window.addEventListener('scroll', scroll, { passive: true });
window.addEventListener('pagehide', cleanup);
if (new URLSearchParams(location.search).has('measure')) {
  Object.defineProperty(window, 'docsPreviewMetrics', {
    value: () => ({ ...app.stats(), scrollTop: scrollY, scrollHeight: pageHeight, moves, strip: strip.value }),
  });
}
