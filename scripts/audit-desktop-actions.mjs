// Static inventory complements the browser suites. It finds missing wiring;
// it cannot prove that a handler succeeds or that an account can use it.
import ts from 'typescript';
import path from 'node:path';
import { readFile, readdir } from 'node:fs/promises';

const root = 'src';
const files = (await readdir(root,{recursive:true})).map(file=>file.split(path.sep).join("/")).filter(file=>file.endsWith('.tsx')).sort();
const counts = {components:files.length,buttons:0,handlers:0,forms:0,delegatedRows:0,disabledIndicators:0,spreadProps:0,links:0,staticRoutes:0};
const issues = [];
const pages = files.filter(f=>f.startsWith('app/') && /(^|\/)page\.tsx$/.test(f))
  .map(f=>f.slice(3,-9)||'/');
function getTag(node) {
  const attributes = new Map(node.attributes.properties.filter(ts.isJsxAttribute)
    .map(item=>[item.name.getText(),item.initializer]));
  const tag = node.tagName.getText();
  return {
    tag: tag==='UiNode' ? attributes.get('as')?.text : tag, attributes,
    spread: node.attributes.properties.some(ts.isJsxSpreadAttribute),
  };
}
const routes = pages.map(page=>page.split('/'));
const routeExists = route=>routes.some(segments=>{
  const parts = route.split('/');
  return parts.length===segments.length && parts.every((part,i)=>part===segments[i]||/^\[.+\]$/.test(segments[i]));
});
function hasAncestor(node, tag, event) {
  for(let parent=node.parent;parent;parent=parent.parent){
    if(!ts.isJsxElement(parent)) continue;
    const ancestor = getTag(parent.openingElement);
    if(ancestor.tag===tag && (!event || ancestor.attributes.has(event))) return true;
  }
  return false;
}
function scan(source) {
  const problem = (node,reason) => {
    const {line} = source.getLineAndCharacterOfPosition(node.getStart(source));
    issues.push({file:source.fileName,line:line+1,reason});
  };
  function visit(node) {
    if(ts.isJsxOpeningElement(node)||ts.isJsxSelfClosingElement(node)){
      const {tag,attributes:attrs,spread}=getTag(node);
      const get = key=>attrs.get(key)?.text;
      if(tag==='button'||get('role')==='button'){
        counts.buttons++;
        const event=['onClick','onPointerDown','onMouseDown','onDoubleClick','onClickCapture'].find(key=>attrs.has(key));
        if(event){
          const callback = attrs.get(event)?.expression;
          counts.handlers++;
          if(callback && (ts.isArrowFunction(callback)||ts.isFunctionExpression(callback))){
            const body=callback.body;
            if(ts.isBlock(body)&&!body.statements.length||ts.isIdentifier(body))problem(node,'Empty handler or function reference returned');
          } else if(callback && ['null','undefined','false'].includes(callback.getText()))problem(node,'Inert handler');
        }else if(tag==='button' && get('type')!=='button' && (hasAncestor(node,'form')||attrs.has('form')))counts.forms++;
        else if(hasAncestor(node,'tr','onClick'))counts.delegatedRows++;
        else if(attrs.has('disabled')&&!attrs.get('disabled'))counts.disabledIndicators++;
        else if(spread)counts.spreadProps++;
        else problem(node,'No local handler or form owner');
      }
      if(['a','Link','UiLink'].includes(tag)) {
        counts.links++;
        const href=get('href');
        if(!attrs.has('href')&&!spread&&!attrs.has('onClick'))problem(node,'Missing destination');
        if(typeof href==='string'){
          if(!href.trim()||['#','javascript:void(0)'].includes(href.trim()))problem(node,'Empty link');
          if(href.startsWith('/')&&!href.startsWith('//')){
            const route=href.split(/[?#]/)[0];
            if(!path.extname(route)&&!route.startsWith('/api/')){
              counts.staticRoutes++;
              if(!routeExists(route))problem(node,'No page for '+route);
            }
          }
        }
      }
    }
    ts.forEachChild(node,visit);
  }
  visit(source);
}
for(const file of files) {
  const name = path.join(root,file);
  scan(ts.createSourceFile(name,await readFile(name,'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX));
}
console.log(JSON.stringify({counts,issues},null,2));
if(issues.length)process.exitCode=1;
