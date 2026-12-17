// Hand-picked films only; Kanopy publishes no open catalogue. Each entry's Kanopy page was opened and matched by
// title, year and directors. Add a film to films.json, then run: node cli.js import kanopy
export const provider={id:'kanopy',name:'Kanopy US',website:'https://www.kanopy.com/'};
export const inputFile='providers/kanopy/films.json';
export function normalize(film){
 const url='https://www.kanopy.com/en/product/'+film.kanopyId;
 return {providerId:provider.id,providerMovieId:film.kanopyId,title:film.title,year:film.year,
  director:film.director,directorScope:'work',country:film.country,
  cast:film.cast,description:film.description,genres:film.genres,spokenLanguages:film.spokenLanguages,
  runtimeMinutes:film.runtimeMinutes,posterUrl:film.posterUrl,contentType:'film',watchUrl:url,sourceUrl:url,checkedAt:film.checkedAt,
  offers:[{countryCode:'US',accessType:'free',url}],
  accessOptions:[{countryCode:'US',accessType:'free',externalProviderId:'191',providerName:'Kanopy',url}],
  detailsStatus:'kanopy_library_card_required'};
}
