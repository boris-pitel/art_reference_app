// Russian song files often carry everything in the title: «Мурманск ('Есть город матросов...') муз. С.Никитина, ст. П.Шубина 1979».
// This separates the title, first line, authors and year.
const people=[['Кусургашев','Максим Кусургашев'],['Якушев','Ада Якушева'],['Смеляков','Ярослав Смеляков'],['Богдасаров','Светлана Богдасарова'],['Клячкин','Евгений Клячкин'],
 ['Городницк','Александр Городницкий'],['Окуджав','Булат Окуджава'],['Берко[ве]ск','Виктор Берковский'],['Панюшкин','Ю. Панюшкин'],['Никитин','Сергей Никитин'],['Шубин','П. Шубин'],
 ['Красновск','В. Красновский'],['Ряшенцев','Юрий Ряшенцев'],['Гинзбург','О. Гинзбург'],['Шангин','Г. Шангин-Березовский'],['Левин','Б. Левин'],['Аедоницк','Павел Аедоницкий'],
 ['Сухарев','Дмитрий Сухарев'],['Кукин','Юрий Кукин'],['Ким','Юлий Ким'],['Зырянов','В. Зырянов'],['Полоскин','Борис Полоскин'],['Кончаловск','Наталья Кончаловская'],['Анчаров','Михаил Анчаров'],
 ['Инбер','Вера Инбер'],['Колмановск','Эдуард Колмановский'],['Ваншенкин','Константин Ваншенкин'],['Пономаренко','Григорий Пономаренко'],['Есенин','Сергей Есенин'],['Фридман','В. Фридман'],
 ['Злотнико','Н. Злотников'],['Дулов','Александр Дулов'],['Синельников','М. Синельников'],['Киплинг','Редьярд Киплинг'],['Лепск','Г. Лепский'],['Коган','Павел Коган'],['Асанов','Н. Асанов'],
 ['Ковал','Юрий Коваль'],['Вихорев','Валентин Вихорев'],['Галич','Александр Галич'],['Визбор','Юрий Визбор']].map(([stem,name])=>[new RegExp('(?:^|[\\s.])'+stem+'(?:$|[^\\p{L}]|\\p{L}{1,4}(?:$|[^\\p{L}]))','u'),name]);
const translators={'Е.Евтушенко':'Евгений Евтушенко','С.Маршака':'Самуил Маршак'};
export function personName(text){
 const translated=/^(.*?)\s+в пер\.\s*(.+)$/.exec(text);
 if(translated)return `${personName(translated[1])} (перевод: ${translators[translated[2]]??translated[2]})`;
 if(/немецк.*нар/.test(text))return 'немецкая народная';if(/^нар/.test(text))return 'народная';
 return people.find(([pattern])=>pattern.test(text))?.[1]??text.replace(/\.(?=\p{L})/gu,'. ').trim();
}
const names=text=>text.split(/\s*,\s*|\s+и\s+/).map(t=>t.trim()).filter(Boolean).map(personName);
export function parseCredits(text,performer){
 const result={words:[],music:[]};
 for(const part of text.split(/,\s*(?=(?:муз|ст)\.)/)){
  const match=/^(муз\. и ст\.|муз\.|ст\.|по стихам)?\s*(совм(?:\.|естно) с)?\s*(.+)$/.exec(part.trim());if(!match)continue;
  const [,kind='муз. и ст.',together,who]=match,list=[...(together?[performer]:[]),...names(who)];
  if(kind.includes('муз.'))result.music.push(...list);if(kind.includes('ст'))result.words.push(...list);
 }
 return {words:result.words.join(', '),music:result.music.join(', ')};
}
export function russianQuotes(text){
 for(let before='';before!==text;){before=text;text=text.replace(/(^|[\s(])'([^']+)'(?=$|[^\p{L}'])/u,'$1«$2»');}
 return text;
}
const tidy=text=>russianQuotes(text.replace(/\s+/g,' ').replace(/ - /g,' – ').replace(/^[\s,–-]+|[\s,–-]+$/g,''));
export function splitTitle(source,{performer=''}={}){
 let text=source.replace(/\s+/g,' ').trim(),year='',credits={words:'',music:''};const details=[];
 const take=pattern=>{const match=pattern.exec(text);if(match)text=(text.slice(0,match.index)+' '+text.slice(match.index+match[0].length)).trim();return match;};
 // A magazine report that contains several songs.
 const report=take(/\s-\s(с песн(?:ей|ями) .+)$/);if(report)return {title:tidy(text),detail:tidy(report[1]),year:/, ((?:19|20)\d\d), №/.exec(report[1])?.[1]??'',words:'',music:''};
 const bonus=take(/\s*\(бонус[- ]трек\)$/),concert=take(/\s-\sс (концерта .+)$/);
 if(concert)year=/(?:19|20)\d\d$/.exec(concert[1])?.[0]??'';
 else year=take(/(?:^|[\s)-])((?:ок\.\s*)?(?:19|20)\d\d(?:-е гг\.|-(?:19|20)?\d\d)?)$/)?.[1].replace(/(\d)-(?=\d)/,'$1–')??'';
 // The year may follow the closing bracket with no space.
 if(year&&/\([^)]*$/.test(text))text+=')';
 text=text.replace(/[\s–-]+$/,'');
 const written=take(/(?:^|\s)(?:-\s*)?((?:муз\.|ст\.|совм\.|совместно с|по стихам).+)$/);if(written)credits=parseCredits(written[1],performer);
 const line=/\(\s*'(.*?[.?!…])\s*'\s*\)/.exec(text);
 if(line){details.push('«'+russianQuotes(line[1].trim().replace(/\s+(?=\.{3}$)/,'').replace(/ - /g,' – ').replace(/^-\s*/,'– ').replace(/\?\.\.$/,'?..').replace(/(?<![?!])\.{3,}$/,'…'))+'»');const after=tidy(text.slice(line.index+line[0].length));text=text.slice(0,line.index);if(after)details.push(after);}
 if(concert)details.push(tidy('с '+concert[1]));if(bonus)details.push('бонус-трек');
 return {title:tidy(text)||tidy(source),detail:details.join(' · '),year,...credits};
}
