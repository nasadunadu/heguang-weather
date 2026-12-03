import { Activity, Car, Shirt, Umbrella } from 'lucide-react';
import { motion } from 'motion/react';
import type { WeatherBundle } from '../../types/weather';

interface LifestyleCardProps {
  bundle: WeatherBundle;
}

/**
 * 「和光四时锦囊」：基于当日物理温差、降水概率、国标 AQI 与紫外线自动计算的零广告决策建议
 */
export function LifestyleCard({ bundle }: LifestyleCardProps) {
  const { current, aqi, daily16 } = bundle;
  const today = daily16[0];
  const tomorrow = daily16[1] || today;
  const tempDiff = +(today.tmax - today.tmin).toFixed(1);

  const dress =
    today.tmin <= 4
      ? { tag: '防寒保暖', desc: '羽绒服或厚大衣，早晚偏冷护颈' }
      : today.tmax >= 26
        ? { tag: '轻薄透气', desc: '短袖薄衫为主，午间注意防晒' }
        : today.tmax >= 20
          ? { tag: '洋葱穿搭', desc: '薄外套搭针织/卫衣，午间轻暖' }
          : { tag: '夹克风衣', desc: '长袖叠穿轻外套，早晚添衣' };

  const umbrella =
    today.prob >= 55 || today.precip >= 1.0
      ? { tag: '建议带伞', desc: `降水概率 ${today.prob}%，路面易湿滑` }
      : today.prob >= 30
        ? { tag: '备折伞', desc: `局部偶有阵雨（${today.prob}%）` }
        : { tag: '无需带伞', desc: '今日天朗气清，降水概率极低' };

  const wash =
    today.precip < 0.5 && tomorrow.precip < 0.5 && today.prob < 35
      ? { tag: '极宜晾晒', desc: '今明无雨，洗车与户外晾晒皆佳' }
      : { tag: '暂缓洗车', desc: '近期有降水过程，建议雨后再洗' };

  const sport =
    aqi.cnAqi <= 100 && today.precip < 2 && current.windSpeed < 28
      ? { tag: '适宜漫跑', desc: `国标 AQI ${aqi.cnAqi}（${aqi.level}），空气清润` }
      : { tag: '宜转室内', desc: '受降水、风力或空气影响，宜室内舒展' };

  const items = [
    { icon: Shirt, title: '穿衣', sub: `温差 ${tempDiff}°`, ...dress, tone: 'text-[var(--accent-terracotta)]' },
    { icon: Umbrella, title: '雨具', sub: `${today.prob}%`, ...umbrella, tone: 'text-[var(--accent-celadon)]' },
    { icon: Car, title: '洗晒', sub: `湿 ${current.humidity}%`, ...wash, tone: 'text-[var(--accent-ochre)]' },
    { icon: Activity, title: '运动', sub: `AQI ${aqi.cnAqi}`, ...sport, tone: 'text-[var(--accent-jade)]' },
  ];

  return (
    <motion.section
      initial={{ opacity: 0, y: 14 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.2 }}
      transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
      className="paper-card rounded-[22px] p-4"
    >
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="h-4 w-1 rounded-full bg-[var(--accent-jade)]" aria-hidden="true" />
          <h2 className="text-[17px] font-semibold text-[var(--ink-primary)]">四时锦囊</h2>
        </div>
        <span className="text-[13px] text-[var(--ink-muted)]">基于实时物理指标演算</span>
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        {items.map((it) => {
          const Icon = it.icon;
          return (
            <motion.div
              key={it.title}
              whileTap={{ scale: 0.975 }}
              className="paper-card-soft rounded-2xl p-3.5"
            >
              <div className="flex items-center justify-between gap-1">
                <span className="inline-flex shrink-0 items-center gap-1.5 text-[15.5px] font-semibold text-[var(--ink-primary)]">
                  <Icon className={`h-4 w-4 ${it.tone}`} aria-hidden="true" />
                  {it.title}
                </span>
                <span className="shrink-0 whitespace-nowrap rounded-full bg-white/90 px-2 py-0.5 text-[12.5px] font-semibold text-[var(--ink-secondary)]">
                  {it.tag}
                </span>
              </div>
              <p className="mt-2 text-[14px] leading-relaxed text-[var(--ink-secondary)]">{it.desc}</p>
            </motion.div>
          );
        })}
      </div>
    </motion.section>
  );
}
