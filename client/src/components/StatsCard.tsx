import { LucideIcon, TrendingUp, TrendingDown, Minus } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { useEffect, useState, useRef } from "react";

interface StatsCardProps {
  title: string;
  value: string | number;
  icon: LucideIcon;
  description?: string;
  trend?: "up" | "down" | "neutral";
  trendValue?: string;
  suffix?: string;
  animate?: boolean;
  variant?: "default" | "ring";
  ringColor?: "emerald" | "blue" | "amber" | "primary";
  ringMax?: number;
  containerClassName?: string;
  iconCircleClassName?: string;
}

function useCountUp(end: number, duration: number = 1000, enabled: boolean = true, decimals: number = 0) {
  const [count, setCount] = useState(0);
  const startTime = useRef<number | null>(null);
  const frameRef = useRef<number>();

  useEffect(() => {
    if (!enabled || typeof end !== 'number' || isNaN(end)) {
      setCount(end);
      return;
    }

    setCount(0);
    startTime.current = null;

    const animate = (timestamp: number) => {
      if (!startTime.current) startTime.current = timestamp;
      const progress = Math.min((timestamp - startTime.current) / duration, 1);
      
      // Ease out cubic
      const eased = 1 - Math.pow(1 - progress, 3);
      const multiplier = Math.pow(10, decimals);
      setCount(Math.round(eased * end * multiplier) / multiplier);

      if (progress < 1) {
        frameRef.current = requestAnimationFrame(animate);
      }
    };

    frameRef.current = requestAnimationFrame(animate);

    return () => {
      if (frameRef.current) cancelAnimationFrame(frameRef.current);
    };
  }, [end, duration, enabled, decimals]);

  return count;
}

function ProgressRing({ 
  value, 
  size = 48, 
  strokeWidth = 4,
  color = "emerald"
}: { 
  value: number; 
  size?: number; 
  strokeWidth?: number;
  color?: "emerald" | "blue" | "amber" | "primary";
}) {
  const radius = (size - strokeWidth) / 2;
  const circumference = radius * 2 * Math.PI;
  const offset = circumference - (value / 100) * circumference;
  
  const colorClasses = {
    emerald: "stroke-[#3F5640] dark:stroke-[#8FB28F]",
    blue: "stroke-[#B08A45] dark:stroke-[#D9B870]",
    amber: "stroke-[#8A5A12] dark:stroke-[#E0AE5C]",
    primary: "stroke-[#2E221B] dark:stroke-[#F3E7D6]",
  };

  return (
    <svg width={size} height={size} className="transform -rotate-90">
      <circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        strokeWidth={strokeWidth}
        fill="none"
        className="stroke-[rgba(176,138,69,.18)]"
      />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        strokeWidth={strokeWidth}
        fill="none"
        strokeLinecap="round"
        className={`${colorClasses[color]} transition-all duration-1000 ease-out`}
        style={{
          strokeDasharray: circumference,
          strokeDashoffset: offset,
        }}
      />
    </svg>
  );
}

export default function StatsCard({ 
  title, 
  value, 
  icon: Icon, 
  description, 
  trend,
  trendValue,
  suffix,
  animate = true,
  variant = "default",
  ringColor = "emerald",
  ringMax,
  containerClassName,
  iconCircleClassName,
}: StatsCardProps) {
  const [isVisible, setIsVisible] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const timer = setTimeout(() => setIsVisible(true), 100);
    return () => clearTimeout(timer);
  }, []);

  const numericValue = typeof value === 'number' ? value : parseFloat(value as string);
  const isNumeric = typeof value === 'number' || !isNaN(numericValue);
  const hasDecimals = isNumeric && numericValue !== Math.floor(numericValue);
  const animatedValue = useCountUp(isNumeric ? numericValue : 0, 800, animate && isVisible && isNumeric, hasDecimals ? 1 : 0);

  const displayValue = isNumeric ? (hasDecimals ? animatedValue.toFixed(1) : animatedValue) : value;

  const TrendIcon = trend === 'up' ? TrendingUp : trend === 'down' ? TrendingDown : Minus;
  const trendColor = trend === 'up' ? 'text-emerald-500' : trend === 'down' ? 'text-red-500' : 'text-muted-foreground';

  if (variant === "ring") {
    const isPercentage = suffix === "%";
    let ringPercentage: number;
    if (isPercentage) {
      ringPercentage = isNumeric ? Math.min(animatedValue, 100) : 0;
    } else if (ringMax && isNumeric) {
      ringPercentage = Math.min((animatedValue / ringMax) * 100, 100);
    } else {
      ringPercentage = isNumeric && numericValue > 0 ? 100 : 0;
    }
    
    return (
      <Card 
        ref={cardRef}
        className={`group relative overflow-visible transition-all duration-500 hover:-translate-y-0.5 hover:shadow-lg dark:border-[rgba(217,184,112,.16)] ${
          isVisible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-2'
        } ${containerClassName ?? ''}`}
        data-testid={`card-stat-${title.toLowerCase().replace(/\s+/g, '-')}`}
      >
        <CardContent className="p-5 sm:p-6">
          <div className="flex items-center gap-4">
            <div className={iconCircleClassName ? `relative flex-shrink-0 flex items-center justify-center w-14 h-14 rounded-full ${iconCircleClassName}` : "relative flex-shrink-0"}>
              <ProgressRing value={ringPercentage} size={56} strokeWidth={5} color={ringColor} />
              <div className="absolute inset-0 flex items-center justify-center">
                <Icon className={`w-5 h-5 ${iconCircleClassName ? '' : 'text-foreground/70 dark:text-foreground/80'}`} strokeWidth={1.5} />
              </div>
            </div>
            <div className="flex-1 min-w-0">
              <p className="ln-cap mb-1.5 leading-tight">{title}</p>
              <div className="flex items-baseline gap-1">
                <p className="ln-figure text-[34px] sm:text-[40px] leading-none text-foreground">
                  {displayValue}
                </p>
                {suffix && (
                  <span className="ln-figure text-lg text-[var(--ln-label)]">{suffix}</span>
                )}
              </div>
              {description && (
                <p className="text-xs text-[var(--ln-text)] mt-1.5">{description}</p>
              )}
            </div>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card 
      ref={cardRef}
      className={`group relative overflow-visible transition-all duration-500 hover:-translate-y-0.5 hover:shadow-lg dark:border-[rgba(217,184,112,.16)] ${
        isVisible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-2'
      } ${containerClassName ?? ''}`}
      data-testid={`card-stat-${title.toLowerCase().replace(/\s+/g, '-')}`}
    >
      <CardContent className="p-5 sm:p-6">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-3">
            <div className={`flex items-center justify-center w-9 h-9 rounded-lg ${iconCircleClassName ?? 'bg-muted dark:bg-white/5 border border-border/50 dark:border-[hsl(45,85%,55%,0.1)]'}`}>
              <Icon className={`w-4 h-4 ${iconCircleClassName ? '' : 'text-muted-foreground dark:text-[hsl(45,85%,65%)]'}`} strokeWidth={1.5} />
            </div>
            <p className="ln-cap">{title}</p>
          </div>
          {trend && (
            <div className={`flex items-center gap-1 ${trendColor}`}>
              <TrendIcon className="w-3.5 h-3.5" />
              {trendValue && <span className="text-xs font-medium">{trendValue}</span>}
            </div>
          )}
        </div>
        <div className="flex items-baseline gap-1">
          <p className="ln-figure text-4xl sm:text-[44px] leading-none text-foreground">
            {displayValue}
          </p>
          {suffix && (
            <span className="text-lg font-medium text-muted-foreground">{suffix}</span>
          )}
        </div>
        {description && (
          <p className="text-xs text-muted-foreground mt-2">{description}</p>
        )}
      </CardContent>
    </Card>
  );
}
