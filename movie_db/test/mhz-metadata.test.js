import test from 'node:test';
import assert from 'node:assert/strict';
import {metadata,normalizeCountryLabel,normalizeGenreLabel} from '../providers/mhz_choice/metadata.js';

const page=(header,plot='Full plot, including the ending.',extra='')=>`<meta name="description" content="Short teaser"><div class="collection-description"><p>${header}<br>${plot}</p></div>${extra}`;

test('MHz metadata reads full visible plot, mixed-case country and header without a year',()=>{
 const r=metadata(page('Drama-Crime | Kazakhstan | KAZAKH WITH ENGLISH SUBTITLES | TV-14'));
 assert.equal(r.description,'Full plot, including the ending.');assert.equal(r.year,null);assert.equal(r.country,'Kazakhstan');
 assert.deepEqual(r.genres,['Crime Drama']);assert.deepEqual(r.spokenLanguages,['Kazakh']);assert.equal(r.subtitles,'English');
 assert.equal(r.rawMetadata.descriptionSource,'visible_description');assert.ok(!r.genres.includes('Nordic Noir'));
});

test('MHz metadata preserves year line, co-production countries and explicit dubbed language',()=>{
 const r=metadata(page('DRAMA | France / Belgium | DUBBED IN ENGLISH | TV-14 |\n2009','A village during the war.'));
 assert.equal(r.year,2009);assert.equal(r.country,'France / Belgium');assert.deepEqual(r.spokenLanguages,['English']);assert.equal(r.subtitles,null);
 assert.equal(r.description,'A village during the war.');
});

test('MHz direct-video plot excludes tag and crew text and only uses explicitly labelled directors',()=>{
 const r=metadata(`<meta name="description" content="Short plot"><div data-truncate><p>DRAMA - CRIME | FRANCE | FRENCH WITH ENGLISH SUBTITLES | TV-14<br>Agent OSS infiltrates an organization.</p><b>Tags</b><a data-meta-field-name="tags" data-meta-field-value="French">French</a><div><a data-meta-field-name="crew" data-meta-field-value="André Hunebelle">André Hunebelle</a><span>director</span></div><div><a data-meta-field-name="crew" data-meta-field-value="An Editor">An Editor</a><span>editor</span></div><a data-meta-field-name="release_dates" data-meta-field-value="2022-12-06">2022</a></div>`);
 assert.equal(r.description,'Agent OSS infiltrates an organization.');assert.equal(r.director,'André Hunebelle');assert.equal(r.cast,null);assert.equal(r.year,null);
 assert.deepEqual(r.rawMetadata.metadata.crew,['André Hunebelle','An Editor']);
});

test('MHz metadata retains unsupported source labels as evidence without inventing country or genre',()=>{
 const r=metadata(page('MYSTERY | ATLANTIS | ENGLISH | TV-MA | 2010'));
 assert.equal(r.country,null);assert.deepEqual(r.genres,['Mystery']);assert.deepEqual(r.rawMetadata.unrecognizedCountryLabels,['ATLANTIS']);
 assert.equal(r.year,2010);assert.deepEqual(r.spokenLanguages,['English']);
});

test('MHz metadata accepts plain synopsis and does not infer cast, genre or country from story',()=>{
 const r=metadata('<div class="collection-description"><p>French detective Jane investigates a crime.</p></div>');
 assert.equal(r.description,'French detective Jane investigates a crime.');assert.deepEqual(r.genres,[]);assert.equal(r.cast,null);assert.equal(r.director,null);assert.equal(r.country,null);
});

test('MHz metadata handles reordered headers and captions while keeping provider typos unresolved',()=>{
 const dubbed=metadata(page('DUBBED IN ENGLISH | DRAMA - CRIME | SWEDEN | TV-MA | 2014'));
 assert.equal(dubbed.country,'Sweden');assert.deepEqual(dubbed.genres,['Crime Drama']);assert.deepEqual(dubbed.spokenLanguages,['English']);
 const captioned=metadata(page('DRAMA - CRIME | SOUTH AFRICA | ENGLISH WITH ENGLISH CAPTIONS | TV-14 | 2021'));
 assert.deepEqual(captioned.spokenLanguages,['English']);assert.equal(captioned.subtitles,'English');
 const typo=metadata(page('MYSTERY | GERMANY | GERMANY WITH ENGLISH SUBTITLES | TV-14'));
 assert.equal(typo.country,'Germany');assert.equal(typo.spokenLanguages,null);assert.deepEqual(typo.genres,['Mystery']);assert.equal(typo.subtitles,'English');
});

test('MHz direct-video synopsis preserves every paragraph before labelled metadata',()=>{
 const r=metadata(`<meta name="description" content="A short teaser."><div data-truncate><p>THRILLER | FRANCE | FRENCH WITH ENGLISH SUBTITLES | TV-14<br>A detective receives a message.</p><p>She follows a <strong>dangerous clue</strong> to a remote village.</p><div><p>The case changes her life.</p></div><div><b>Tags</b></div><div class="meta-data-info"><p>Not part of the plot.</p><a data-meta-field-name="tags" data-meta-field-value="France">France</a></div><p>Also not part of the plot.</p></div>`);
 assert.equal(r.description,'A detective receives a message.\nShe follows a dangerous clue to a remote village.\nThe case changes her life.');
 assert.equal(r.rawMetadata.descriptionSource,'visible_description');
});

test('MHz reordered malformed language labels are never genres',()=>{
 const r=metadata(page('DUBBED N ENGISH | DRAMA-CRIME | DENMARK | TV-MA | 2016'));
 assert.deepEqual(r.genres,['Crime Drama']);assert.equal(r.spokenLanguages,null);assert.equal(r.country,'Denmark');
 assert.ok(r.rawMetadata.header.includes('DUBBED N ENGISH'));
});

test('MHz explicit constituent countries and Gaelic retain the provider specificity',()=>{
 const w=metadata(page('DRAMA | WALES | WELSH WITH ENGLISH SUBTITLES | TV-14 | 2020'));
 assert.equal(w.country,'Wales');assert.deepEqual(w.spokenLanguages,['Welsh']);
 const s=metadata(page('DRAMA | SCOTLAND | GAELIC WITH ENGLISH SUBTITLES | TV-14 | 2020'));
 assert.equal(s.country,'Scotland');assert.deepEqual(s.spokenLanguages,['Gaelic']);
 assert.equal(normalizeCountryLabel('France / Belgium'),'France / Belgium');assert.equal(normalizeCountryLabel('FRENCH'),null);
 assert.equal(normalizeCountryLabel('SWEDISH'),null);assert.equal(normalizeGenreLabel('comedy'),'Comedy');
});

test('MHz repairs a delimiter typo only beside a recognized explicit country and preserves raw evidence',()=>{
 const header='DRAMA - CRIME I ARGENTINA | SPANISH WITH ENGLISH SUBTITLES | TV-14 | 2021';
 const r=metadata(page(header));assert.equal(r.country,'Argentina');assert.deepEqual(r.genres,['Crime Drama']);
 assert.equal(r.year,2021);assert.deepEqual(r.spokenLanguages,['Spanish']);assert.equal(r.rawMetadata.header,header);
 const unsupported=metadata(page('DRAMA - CRIME I ATLANTIS | ENGLISH | TV-14 | 2021'));
 assert.equal(unsupported.country,null);assert.ok(unsupported.rawMetadata.header.includes('I ATLANTIS'));
});

test('MHz country-slot language typo does not add an original audio track to a dubbed title',()=>{
 const r=metadata(page('MYSTERY | FRENCH | DUBBED IN ENGLISH | TV-14 | 2015'));
 assert.equal(r.country,null);assert.deepEqual(r.spokenLanguages,['English']);assert.deepEqual(r.genres,['Mystery']);
 assert.ok(r.rawMetadata.header.includes('FRENCH'));
 const original=metadata(page('MYSTERY | SWEDISH | SWEDISH WITH ENGLISH SUBTITLES | TV-14 | 2015'));
 assert.equal(original.country,null);assert.deepEqual(original.spokenLanguages,['Swedish']);
});

test('MHz wrapped production header consumes rating and year without contaminating synopsis',()=>{
 for(const tail of ['TV-14 | 2006','TV-14 |  2006']){
  const r=metadata(page('MYSTERY | SWEDEN | SCANDINAVIAN CRIME FICTION | SWEDISH WITH ENGLISH SUBTITLES |\n'+tail+'\n','A detective investigates.'));
  assert.equal(r.year,2006);assert.equal(r.description,'A detective investigates.');assert.equal(r.country,'Sweden');
  assert.deepEqual(r.genres,['Mystery','Scandinavian Crime Fiction']);assert.deepEqual(r.spokenLanguages,['Swedish']);
 }
});
