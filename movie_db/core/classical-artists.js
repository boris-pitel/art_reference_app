// The people and ensembles heard in a classical piece, for the Artist filter. They are taken from the album's performer
// and the piece's "with", which read like "Earl Wild, Royal Philharmonic Orchestra" or "Primrose, viola; Piatigorsky, cello".
const instruments=/^(?:(?:1st|2nd) )?(?:piano|violin|viola|cello|double bass|organ|harpsichord|flute|oboe|clarinet|horn|bassoon|trumpet|percussion|soprano|mezzo-soprano|contralto|alto|tenor|baritone|bass|narrator|conductor)$/;
// The Heifetz booklet gives only the last names of his partners.
const full={'J. Pasternack':'Josef Pasternack','J. Barbirolli':'John Barbirolli','Barbirolli':'John Barbirolli','Koussevitzky':'Serge Koussevitzky','Feuermann':'Emanuel Feuermann','Ormandy':'Eugene Ormandy','Toscanini':'Arturo Toscanini','E. Goossens':'Eugene Goossens','Waxman':'Franz Waxman','Steinberg':'William Steinberg','Sargent':'Malcolm Sargent','Bay':'Emanuel Bay','Susskind':'Walter Susskind','Moiseiwitsch':'Benno Moiseiwitsch','Wallenstein':'Alfred Wallenstein','A. Wallenstein':'Alfred Wallenstein','Munch':'Charles Munch','Reiner':'Fritz Reiner','Hendl':'Walter Hendl','Piatigorsky':'Gregor Piatigorsky','Primrose':'William Primrose','Solomon':'Izler Solomon','Friedman':'Erick Friedman','Beecham':'Thomas Beecham','Voorhees':'Donald Voorhees','Walton':'William Walton','Monteux':'Pierre Monteux','Ellsasser':'Richard Ellsasser','Pennario':'Leonard Pennario','Rubinstein':'Arthur Rubinstein','Lateiner':'Jacob Lateiner',
 'Russian State Symphonic Cappella':'Russian State Symphony Cappella'};
const joint={'Russian State Symphonic Cappella and Orchestra':['Russian State Symphony Cappella','Russian State Symphony Orchestra'],'Danish National Radio Symphony Orchestra and Choir':['Danish National Radio Symphony Orchestra','Danish National Radio Choir']};
const names=text=>(text??'').split(/[;,]/).map(n=>n.trim()).filter(n=>n&&!instruments.test(n)).flatMap(n=>joint[n]??(/Orchestra|Choir|Chorus/.test(n)?[n]:n.split(' and '))).map(n=>full[n]??n);
export function artistsOf(track,album){
 // A disc shared by several players names for each piece the one who plays it.
 return [...new Set([...(album.performer.includes(';')&&track.with?[]:names(album.performer)),...names(track.with)])];
}
// One composer is written in one way, whatever the booklet says.
const composers={'Sergei Rachmaninov':'Sergei Rachmaninoff'};
export const composerName=name=>composers[name]??name;
