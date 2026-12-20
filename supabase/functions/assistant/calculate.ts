// The model writes the operation and this solves it: a language model is not a calculator.
export function calculate(expression:string):number {
  const source=expression.replace(/[$\s]/g,'').replace(/−/g,'-').replace(/[×x]/g,'*').replace(/÷/g,'/').replace(/,(?=\d{3}(?:\D|$))/g,'');
  const tokens=source.match(/\d+(?:\.\d+)?%?|[-+*/()]/g) ?? [];
  if(!tokens.length || source.length>300 || tokens.join('')!==source) throw new Error('Escriba solo números, + - * / y paréntesis');
  let at=0;
  function value():number {
    const token=tokens[at++];
    if(token==='-') return -value();
    if(token==='(') {const inner=sum(); if(tokens[at++]!==')') throw new Error('Falta cerrar un paréntesis'); return inner;}
    if(token===undefined || !/^\d/.test(token)) throw new Error('Operación incompleta');
    return token.endsWith('%')?Number(token.slice(0,-1))/100:Number(token);
  }
  function product():number {let total=value(); while(tokens[at]==='*' || tokens[at]==='/') total=tokens[at++]==='*'?total*value():total/value(); return total;}
  function sum():number {let total=product(); while(tokens[at]==='+' || tokens[at]==='-') total=tokens[at++]==='+'?total+product():total-product(); return total;}
  const total=sum();
  if(at!==tokens.length) throw new Error('Operación incompleta');
  if(!Number.isFinite(total)) throw new Error('No se puede dividir entre cero');
  return Math.round((total+Number.EPSILON)*10000)/10000;
}
