import {parseHtml, all, first, text, hasClass} from '../dafilms/html.js';

export const provider = {id:'azbyka', name:'Azbyka — Азбука веры', website:'https://azbyka.ru/video/'};
export const catalogueUrl = 'https://azbyka.ru/video/1/filmy/xudozhestvennye/';

export function parseCatalogue(html) {
  const doc = parseHtml(html);
  const items = all(doc, node => node.tag === 'h2').flatMap(heading => {
    const link = first(heading, node => node.tag === 'a' && node.attrs.href?.startsWith(provider.website));
    return link ? [{url:link.attrs.href, title:text(link)}] : [];
  });
  const pages = [...new Set(all(doc, node => node.tag === 'a' &&
    node.attrs.href?.startsWith(catalogueUrl + 'page/')).map(node => node.attrs.href))];
  if (!items.length) throw new Error('Empty Azbyka catalogue');
  return {items, pages};
}

const countryNames = {'Россия':'Russia','СССР':'Soviet Union','Польша':'Poland','ФРГ':'West Germany','Германия':'Germany','США':'United States','Франция':'France','Великобритания':'United Kingdom','Дания':'Denmark','Италия':'Italy','Венгрия':'Hungary','Украина':'Ukraine','Беларусь':'Belarus','Белоруссия':'Belarus','Белорусия':'Belarus','Канада':'Canada','Австралия':'Australia','Чехия':'Czechia','Испания':'Spain','Греция':'Greece'};
const genres = {'драма':'Drama','комедия':'Comedy','мелодрама':'Melodrama','исторический':'History','история':'History','семейный':'Family','приключения':'Adventure','биография':'Biography'};
const labels = '(?:Режисс[её]р(?:-постановщик|ы)?|В (?:главных )?ролях|Акт[её]ры|Страна(?: производства)?|Страны|Жанр|Год(?: выпуска| выхода| производства)?|Продолжительность|Язык|Перевод|Производство|Сценарий|Продюсер|Оператор|Композитор)';

function paragraphText(node) {
  if (typeof node === 'string') return node.replace(/\s+/g, ' ');
  if (node.tag === 'br') return '\n';
  return node.children.map(paragraphText).join('');
}

export function parseFilm(html, url, checkedAt) {
  const doc = parseHtml(html), article = first(doc, node => hasClass(node, 'article-single-content'));
  const title = text(first(doc, node => node.tag === 'h1'));
  if (!article || !title) throw new Error('Missing Azbyka film content');
  const paragraphs = all(article, node => node.tag === 'p').flatMap(node => paragraphText(node).split('\n')).map(line => line.trim()).filter(Boolean);
  const body = paragraphs.join('\n');
  if (/\/istorija-hristianstva-v-mirovom-kinematografe\/|\/istoricheskaja-sudba-rossii-v-otechestvennom-kinematografe\//.test(url) ||
    /кинолекторий|кино-и-мир/i.test(url) || /цикл лекций|рецензии на (?:художественные )?фильмы|кинообзор|кинолекци|цикл передач/i.test(body + ' ' + title)) {
    return {excluded:true, title, url, reason:'Film commentary or lecture collection'};
  }
  const players = [...new Set(all(article, node => hasClass(node, 'video-playlist-link') && node.attrs['data-id'])
    .map(node => node.attrs['data-id']))];
  if (!players.length) return {excluded:true, title, url, reason:'No published movie player'};
  const lines = body.replace(new RegExp('\\s+(?=' + labels + '\\s*:)', 'g'), '\n');
  function fact(label) {
    return lines.match(new RegExp('(?:^|\\n)(?:' + label + ')\\s*:\\s*(.*?)(?=\\n|$)', 'i'))?.[1]?.trim() || null;
  }
  const year = Number(fact('Год(?: выпуска| выхода| производства)?')?.match(/(?:18|19|20)\d{2}/)?.[0]) || null;
  const director = fact('Режисс[её]р(?:-постановщик|ы)?');
  const country = fact('Страна(?: производства)?|Страны')?.split(/[,/;]/).map(value => value.replace(/\s*\(.*?\)/g, '').trim()).map(value => countryNames[value] || value).join(' / ') || null;
  const description = lines.split('\n').filter(line => !new RegExp('^' + labels + '\\s*:', 'i').test(line)).join('\n').trim();
  const series = /сериал|телеповесть|цикл (?:из (?:десяти|\d+) )?фильмов|многосерийн/i.test(body + ' ' + title) || players.length > 2;
  const poster = first(doc, node => node.tag === 'meta' && node.attrs.property === 'og:image')?.attrs.content || null;
  const durations = all(article, node => node.tag === 'td').map(node => text(node).match(/\[(\d{1,2}:\d{2}(?::\d{2})?)\]$/)?.[1]).filter(Boolean);
  const durationSeconds = !series && players.length === 1 && durations.length === 1
    ? durations[0].split(':').reduce((seconds, value) => seconds * 60 + Number(value), 0) : null;
  return {
    providerId:provider.id, providerMovieId:new URL(url).pathname.split('/').filter(Boolean).at(-1),
    title, year, director, directorScope:series ? 'series_episodes' : 'work',
    country, cast:fact('В (?:главных )?ролях|Акт[её]ры'), description:description || null,
    genres:(fact('Жанр') || '').split(/[,;]/).map(value => value.trim()).filter(Boolean).map(value => genres[value.toLowerCase()] || value),
    contentType:series ? 'series' : 'film', posterUrl:poster, durationSeconds,
    languageSubtitles:[fact('Язык'),fact('Перевод')].filter(Boolean).join(' · ') || null,
    watchUrl:url, sourceUrl:url, checkedAt, offers:[],
    detailsStatus:'published_player_region_language_unverified',
    rawSource:{metadataLanguage:'ru', playerIds:players, catalogue:catalogueUrl, sourceTitle:title},
  };
}
