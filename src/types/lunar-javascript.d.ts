declare module 'lunar-javascript' {
  export interface JieQi {
    getName(): string;
    getSolar(): Solar;
  }

  export interface LunarTime {
    getZhi(): string;
    getTianShen(): string;
    getTianShenLuck(): string;
  }

  export interface Lunar {
    getDay(): number;
    getMonthInChinese(): string;
    getDayInChinese(): string;
    getYearInGanZhi(): string;
    getMonthInGanZhi(): string;
    getDayInGanZhi(): string;
    getYearShengXiao(): string;
    getJieQi(): string;
    getCurrentJieQi(): JieQi | null;
    getPrevJieQi(wholeDay?: boolean): JieQi | null;
    getWuHou(): string;
    getZhiXing(): string;
    getDayTianShen(): string;
    getDayTianShenType(): string;
    getDayTianShenLuck(): string;
    getDayChongDesc(): string;
    getDaySha(): string;
    getDayPositionTai(): string;
    getPengZuGan(): string;
    getPengZuZhi(): string;
    getXiu(): string;
    getZheng(): string;
    getAnimal(): string;
    getXiuLuck(): string;
    getDayPositionCaiDesc(): string;
    getDayPositionXiDesc(): string;
    getDayPositionFuDesc(): string;
    getDayYi(): string[];
    getDayJi(): string[];
    getFestivals(): string[];
    getTimes(): LunarTime[];
  }

  export class Solar {
    static fromYmd(year: number, month: number, day: number): Solar;
    getWeek(): number;
    getXingZuo(): string;
    getLunar(): Lunar;
    getFestivals(): string[];
    toYmdHms(): string;
  }
}
