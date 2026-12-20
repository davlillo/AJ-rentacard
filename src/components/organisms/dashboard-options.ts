import type {EChartsOption} from 'echarts';
import type {CashPoint,FleetGroup} from '@/controladores/dashboard';
import {money} from '@/controladores/finanzas';

export const dashboardColors={blue:'#2355c4',teal:'#2b9c6a',amber:'#f2b441',
  purple:'#7c5ac7',slate:'#8a92a2',ink:'#151922',muted:'#666e7d',grid:'#e8eaee',income:'#2b9c6a',outgoing:'#3a4152'};
export const fleetLabels:Record<FleetGroup,string>={Disponible:'Disponibles',Alquilado:'Alquilados',
  Reservado:'Reservados','En taller':'En taller','No disponible':'Bloqueados / por revisar'};
export const fleetColors:Record<FleetGroup,string>={Disponible:dashboardColors.teal,Alquilado:dashboardColors.blue,
  Reservado:dashboardColors.amber,'En taller':dashboardColors.purple,'No disponible':dashboardColors.slate};

const base:EChartsOption={textStyle:{fontFamily:"'Geist Variable', sans-serif",color:dashboardColors.muted},
  tooltip:{renderMode:'richText',confine:true,backgroundColor:'#fff',borderColor:'#e8eaee',padding:12,
    textStyle:{color:dashboardColors.ink,fontSize:12}},animationDuration:250};
const dayLabel=(day:string)=>day.slice(8,10)+'/'+day.slice(5,7);

export function cashChartOption(points:CashPoint[]):EChartsOption{
  return{...base,grid:{left:8,right:12,top:18,bottom:8,outerBoundsMode:'same',outerBoundsContain:'axisLabel'},
    tooltip:{...base.tooltip,trigger:'axis',axisPointer:{type:'shadow'},valueFormatter:value=>money(Number(value))},
    xAxis:{type:'category',data:points.map(point=>point.from===point.to?dayLabel(point.from):
      `${dayLabel(point.from)}–${dayLabel(point.to)}`),axisTick:{show:false},axisLine:{show:false},
      axisLabel:{color:dashboardColors.muted,fontSize:11,hideOverlap:true,margin:14}},
    yAxis:{type:'value',axisLabel:{formatter:value=>'$'+new Intl.NumberFormat('en-US',
      {notation:'compact',maximumFractionDigits:1}).format(value),fontSize:11},
      splitLine:{lineStyle:{color:dashboardColors.grid,type:'dashed'}}},
    series:[{name:'Entradas',type:'bar',data:points.map(point=>point.inflow),barMaxWidth:17,
      itemStyle:{color:dashboardColors.income,borderRadius:[4,4,0,0]},emphasis:{focus:'series'}},
    {name:'Salidas',type:'bar',data:points.map(point=>point.outflow),barMaxWidth:17,
      itemStyle:{color:dashboardColors.outgoing,borderRadius:[4,4,0,0]},emphasis:{focus:'series'}}]};
}
