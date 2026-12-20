import { motion } from 'motion/react';
import type { WeatherBundle } from '../../types/weather';
import {
  evaluateLifestyleIndices,
  type DressKind,
  type GearArtMode,
} from '../../utils/presentationLogic';

interface LifestyleCardProps {
  bundle: WeatherBundle;
}

/** 宋韵淡彩微插画 · 穿衣（按真实气温切换羽绒服/薄外套叠穿/夹克/短袖） */
function DressArt({ kind }: { kind: DressKind }) {
  if (kind === 'down') {
    return (
      <svg viewBox="0 0 64 64" className="h-[52px] w-[52px]" fill="none" aria-hidden="true">
        <circle cx="36" cy="34" r="22" fill="#F2E2D4" fillOpacity="0.65" className="dark:opacity-15" />
        {/* 羽绒服轮廓 */}
        <path
          d="M23 18L14 25L18 35L23 32V50H45V32L50 35L54 25L45 18L39 15H29L23 18Z"
          fill="#D4845E"
          fillOpacity="0.92"
        />
        {/* 暖毛领 */}
        <path d="M27 16C29 21 39 21 41 16C39 13 29 13 27 16Z" fill="#FFF7EE" stroke="#C06C47" strokeWidth="1.4" />
        {/* 绗缝横线与拉链 */}
        <path d="M34 21V50" stroke="#FFF4E8" strokeWidth="1.5" strokeLinecap="round" />
        <path d="M24 30H44M24 38H44M24 45H44" stroke="#B65F3A" strokeOpacity="0.45" strokeWidth="1.3" strokeLinecap="round" />
        {/* 小雪星点缀 */}
        <circle cx="14" cy="14" r="1.8" fill="#8AAFC2" />
        <circle cx="53" cy="14" r="1.4" fill="#8AAFC2" fillOpacity="0.7" />
      </svg>
    );
  }
  if (kind === 'tee') {
    return (
      <svg viewBox="0 0 64 64" className="h-[52px] w-[52px]" fill="none" aria-hidden="true">
        <circle cx="36" cy="34" r="22" fill="#F9ECCD" fillOpacity="0.7" className="dark:opacity-15" />
        <circle cx="48" cy="16" r="6" fill="#E8A94A" fillOpacity="0.85" />
        <path
          d="M24 19L15 26L20 33L24 30V49H44V30L48 33L53 26L44 19H39C38 23 30 23 29 19H24Z"
          fill="#E08F63"
          fillOpacity="0.9"
        />
        <path d="M28 36H40" stroke="#FFF6EC" strokeOpacity="0.7" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    );
  }
  if (kind === 'layer') {
    return (
      <svg viewBox="0 0 64 64" className="h-[52px] w-[52px]" fill="none" aria-hidden="true">
        <circle cx="36" cy="34" r="22" fill="#F4E6D6" fillOpacity="0.68" className="dark:opacity-15" />
        {/* 开襟薄外套 */}
        <path
          d="M23 18L14 25L18 35L23 32V50H45V32L50 35L54 25L45 18L39 16H29L23 18Z"
          fill="#C97B55"
          fillOpacity="0.9"
        />
        {/* 内搭浅米针织层次 */}
        <path d="M29 16L34 49L39 16H29Z" fill="#FAF4E8" />
        <path d="M30 20C32 23 36 23 38 20" stroke="#D5A682" strokeWidth="1.4" strokeLinecap="round" />
        {/* 外套微翻领 */}
        <path d="M29 16L27 28L33 34M39 16L41 28L35 34" stroke="#A65A38" strokeOpacity="0.55" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 64 64" className="h-[52px] w-[52px]" fill="none" aria-hidden="true">
      <circle cx="36" cy="34" r="22" fill="#EFE4D7" fillOpacity="0.7" className="dark:opacity-15" />
      <path
        d="M23 18L14 25L18 35L23 32V50H45V32L50 35L54 25L45 18L39 15H29L23 18Z"
        fill="#BD744F"
        fillOpacity="0.9"
      />
      <path d="M29 15L34 25L39 15" fill="#FBF5EB" />
      <path d="M34 25V50" stroke="#FBF5EB" strokeWidth="1.5" strokeLinecap="round" />
      <circle cx="37.5" cy="33" r="1.2" fill="#FBF5EB" />
      <circle cx="37.5" cy="40" r="1.2" fill="#FBF5EB" />
    </svg>
  );
}

/** 宋韵淡彩微插画 · 出行防护（冰雪天冰晶防护 / 有雨撑青瓷伞+细雨 / 无雨收拢晴伞+暖阳） */
function UmbrellaArt({ mode }: { mode: GearArtMode }) {
  if (mode === 'snow') {
    return (
      <svg viewBox="0 0 64 64" className="h-[52px] w-[52px]" fill="none" aria-hidden="true">
        <circle cx="36" cy="34" r="22" fill="#DCECF5" fillOpacity="0.82" className="dark:opacity-15" />
        <path d="M13 33C15 21 24 15 34 15C44 15 53 21 55 33H13Z" fill="#467C9A" fillOpacity="0.9" />
        <path d="M24 33C25 22 29 16 34 15C39 16 43 22 44 33" stroke="#EFF7FC" strokeOpacity="0.65" strokeWidth="1.2" />
        <path d="M34 12V45C34 48.5 31.5 50 29 50C27 50 25.8 48.8 25.8 47" stroke="#8C623E" strokeWidth="2.2" strokeLinecap="round" />
        <circle cx="19" cy="42" r="2" fill="#639BBA" />
        <circle cx="44" cy="41" r="2" fill="#639BBA" />
        <circle cx="51" cy="45" r="1.7" fill="#639BBA" />
      </svg>
    );
  }
  if (mode === 'rain') {
    return (
      <svg viewBox="0 0 64 64" className="h-[52px] w-[52px]" fill="none" aria-hidden="true">
        <circle cx="36" cy="34" r="22" fill="#DCECF1" fillOpacity="0.75" className="dark:opacity-15" />
        {/* 撑开的宋韵青瓷油纸伞 */}
        <path d="M13 33C15 21 24 15 34 15C44 15 53 21 55 33H13Z" fill="#2F6F84" fillOpacity="0.9" />
        <path d="M24 33C25 22 29 16 34 15C39 16 43 22 44 33" stroke="#E8F4F7" strokeOpacity="0.55" strokeWidth="1.2" />
        <path d="M34 12V45C34 48.5 31.5 50 29 50C27 50 25.8 48.8 25.8 47" stroke="#8C623E" strokeWidth="2.2" strokeLinecap="round" />
        {/* 细雨点 */}
        <path d="M19 41L17 46M46 40L44 45M52 38L50 43" stroke="#4D8FA6" strokeWidth="1.7" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 64 64" className="h-[52px] w-[52px]" fill="none" aria-hidden="true">
      <circle cx="36" cy="34" r="22" fill="#DFEEF1" fillOpacity="0.7" className="dark:opacity-15" />
      {/* 晴空暖阳 */}
      <circle cx="46" cy="18" r="6.5" fill="#EBB45A" fillOpacity="0.82" />
      {/* 优雅斜放收拢的晴伞 */}
      <path d="M21 44L38 19L43 23L25 46L21 44Z" fill="#397B90" fillOpacity="0.88" />
      <path d="M39 18L42 14" stroke="#8C623E" strokeWidth="2" strokeLinecap="round" />
      <path d="M23 45L19 50C17.5 51.8 15 51 15 49" stroke="#8C623E" strokeWidth="2.1" strokeLinecap="round" />
      <path d="M29 33L34 37" stroke="#F4EFE4" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

/** 宋韵淡彩微插画 · 晾晒（晴好暖阳清风晒衣 / 有雨灰云斜雨） */
function DryArt({ sunny }: { sunny: boolean }) {
  if (sunny) {
    return (
      <svg viewBox="0 0 64 64" className="h-[52px] w-[52px]" fill="none" aria-hidden="true">
        <circle cx="36" cy="34" r="22" fill="#F8EED8" fillOpacity="0.75" className="dark:opacity-15" />
        {/* 暖金小太阳 */}
        <circle cx="44" cy="20" r="7.5" fill="#E7A545" />
        <path
          d="M44 9V11M44 29V31M33 20H35M53 20H55M36.5 12.5L38 14M50 26L51.5 27.5M51.5 12.5L50 14M38 26L36.5 27.5"
          stroke="#E09A38"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
        {/* 竹竿与随风轻扬的小衣 */}
        <path d="M13 33H39" stroke="#9B774D" strokeWidth="1.8" strokeLinecap="round" />
        <path d="M19 33L16 47H33L31 33H19Z" fill="#FFFDF8" stroke="#D5A96A" strokeWidth="1.4" strokeLinejoin="round" />
        {/* 微风丝 */}
        <path d="M36 43C40 43 43 41.5 47 41.5M38 47.5C43 47.5 46 46 51 46" stroke="#C99953" strokeOpacity="0.7" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 64 64" className="h-[52px] w-[52px]" fill="none" aria-hidden="true">
      <circle cx="36" cy="34" r="22" fill="#E6EAEB" fillOpacity="0.8" className="dark:opacity-15" />
      {/* 柔和云朵 */}
      <path
        d="M21 37H46C50 37 53 34 53 30.2C53 26.8 50.4 24 47 23.6C45.6 18.6 41 15 35.5 15C29.6 15 24.8 19.2 23.9 24.8C20 25.3 17 28.4 17 32.2C17 35 18.8 37 21 37Z"
        fill="#8DA4B2"
        fillOpacity="0.9"
      />
      <path d="M25 42L23 48M34 42L32 48M43 42L41 48" stroke="#538199" strokeWidth="1.9" strokeLinecap="round" />
    </svg>
  );
}

/** 宋韵淡彩微插画 · 运动（宜户外画远山清风步道 / 宜室内画宋韵窗格暖灯） */
function SportArt({ outdoor }: { outdoor: boolean }) {
  if (outdoor) {
    return (
      <svg viewBox="0 0 64 64" className="h-[52px] w-[52px]" fill="none" aria-hidden="true">
        <circle cx="36" cy="34" r="22" fill="#DCEEE4" fillOpacity="0.75" className="dark:opacity-15" />
        {/* 远山青绿一笔 */}
        <path d="M12 45L26 26L36 37L44 29L55 45H12Z" fill="#5D9A82" fillOpacity="0.85" />
        <path d="M26 26L31 31.5L26 33L22 30.5L26 26Z" fill="#E7F4ED" fillOpacity="0.6" />
        {/* 暖日与清风弧 */}
        <circle cx="44" cy="18" r="4.5" fill="#E9AE55" />
        <path d="M15 22C20 20 24 20 29 22" stroke="#47856D" strokeOpacity="0.65" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 64 64" className="h-[52px] w-[52px]" fill="none" aria-hidden="true">
      <circle cx="36" cy="34" r="22" fill="#E0ECE7" fillOpacity="0.75" className="dark:opacity-15" />
      {/* 雅致宋式拱窗 + 室内暖光 */}
      <rect x="20" y="16" width="28" height="32" rx="14" fill="#FFF8EA" stroke="#4D8570" strokeWidth="1.8" />
      <path d="M34 16V48M20 33H48" stroke="#4D8570" strokeOpacity="0.55" strokeWidth="1.4" />
      {/* 室内暖灯微光 */}
      <circle cx="34" cy="27" r="4.2" fill="#E8A94F" fillOpacity="0.85" />
      <path d="M15 48H53" stroke="#4D8570" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

/**
 * 「生活指数」：大字结论 + 状态联动宋韵淡彩微插画（零遮挡高对比、零图片包增重）
 */
export function LifestyleCard({ bundle }: LifestyleCardProps) {
  const { current, aqi, daily16 } = bundle;
  const today = daily16[0];
  const tomorrow = daily16[1] || today;

  const {
    dress,
    gearMode,
    umbrellaLabel,
    isGoodDry,
    dryLabel,
    isGoodOutdoor,
    sportLabel,
  } = evaluateLifestyleIndices({
    current,
    aqi,
    today,
    tomorrow,
  });

  const items = [
    {
      key: 'dress',
      label: dress.label,
      bg: 'bg-gradient-to-br from-[#FBF6F0] to-[#F5EAE0] border-[#EDE0D3] dark:from-[#261F1B] dark:to-[#10181E] dark:border-[#E4976E]/20 dark:shadow-[var(--well-inset)]',
      art: <DressArt kind={dress.kind} />,
    },
    {
      key: 'umbrella',
      label: umbrellaLabel,
      bg: 'bg-gradient-to-br from-[#F3F8FA] to-[#E7F1F5] border-[#DAE7EC] dark:from-[#16252C] dark:to-[#10181E] dark:border-[#76B8C7]/20 dark:shadow-[var(--well-inset)]',
      art: <UmbrellaArt mode={gearMode} />,
    },
    {
      key: 'dry',
      label: dryLabel,
      bg: 'bg-gradient-to-br from-[#FCF8EE] to-[#F5ECD8] border-[#ECE1C9] dark:from-[#242117] dark:to-[#10181E] dark:border-[#DDB261]/20 dark:shadow-[var(--well-inset)]',
      art: <DryArt sunny={isGoodDry} />,
    },
    {
      key: 'sport',
      label: sportLabel,
      bg: 'bg-gradient-to-br from-[#F3F8F5] to-[#E6F1EB] border-[#D9E8E0] dark:from-[#15241F] dark:to-[#10181E] dark:border-[#74BF9E]/20 dark:shadow-[var(--well-inset)]',
      art: <SportArt outdoor={isGoodOutdoor} />,
    },
  ];

  return (
    <motion.section
      initial={{ opacity: 0, y: 14 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.2 }}
      transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
      className="paper-card rounded-[22px] p-4"
    >
      <div className="mb-3 flex items-center gap-2">
        <span className="h-4.5 w-1 rounded-full bg-[var(--accent-jade)]" aria-hidden="true" />
        <h2 className="text-[18px] font-bold text-[var(--ink-primary)]">生活指数</h2>
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        {items.map((it) => (
          <motion.div
            key={it.key}
            whileTap={{ scale: 0.975 }}
            className={`relative flex min-h-[76px] items-center justify-between overflow-hidden rounded-2xl border pl-3.5 pr-2 py-2.5 ${it.bg}`}
          >
            <span className="relative z-10 whitespace-nowrap text-[17.5px] font-bold tracking-tight text-[var(--ink-primary)]">
              {it.label}
            </span>
            <div className="pointer-events-none shrink-0 translate-x-0.5 translate-y-0.5 opacity-95">
              {it.art}
            </div>
          </motion.div>
        ))}
      </div>
    </motion.section>
  );
}
