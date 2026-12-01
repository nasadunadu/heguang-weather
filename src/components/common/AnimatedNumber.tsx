import { animate } from 'motion/react';
import { useEffect, useRef, useState } from 'react';

interface AnimatedNumberProps {
  value: number;
  suffix?: string;
  decimals?: number;
  className?: string;
}

/**
 * 弹性数字滚轮过渡（切换城市/刷新数据时，温度与 AQI 丝滑滚动变化）
 */
export function AnimatedNumber({ value, suffix = '', decimals = 0, className = '' }: AnimatedNumberProps) {
  const prevRef = useRef(value);
  const [display, setDisplay] = useState(value);

  useEffect(() => {
    const from = prevRef.current;
    prevRef.current = value;
    if (from === value) {
      setDisplay(value);
      return;
    }
    const ctrl = animate(from, value, {
      duration: 0.65,
      ease: [0.22, 1, 0.36, 1],
      onUpdate: (latest) => setDisplay(latest),
    });
    return () => ctrl.stop();
  }, [value]);

  const formatted = decimals > 0 ? display.toFixed(decimals) : String(Math.round(display));
  return (
    <span className={className}>
      {formatted}
      {suffix}
    </span>
  );
}
