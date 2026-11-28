import {DatabaseSync} from 'node:sqlite';
import {resolve} from 'node:path';
import {titleGroups} from '../../core/title-groups.js';
import {createRetrieval} from '../../isearch/retrieval.js';
import {embed} from '../../isearch/model.js';
import {rank} from '../../isearch/core.js';
export function frozenSearch(root){
 const index=new DatabaseSync(resolve(root,'isearch.sqlite'),{readOnly:true});
 const catalogue=new DatabaseSync(resolve(root,'movies.sqlite'),{readOnly:true});
 const movies=catalogue.prepare('SELECT id,title,year,director,country,content_type FROM movies ORDER BY title COLLATE NOCASE,id').all();
 const groups=titleGroups(catalogue,movies);
 for(const movie of movies)movie.workId=groups.workId(movie.id);
 const retrieval=createRetrieval(resolve(root,'isearch.sqlite.candidates.sqlite'));
 return {
  workKey(id){return groups.workId(id);},
  async search(query){
   const [vector]=await embed([query]);
   const selected=retrieval.select(index,query,vector,movies);
   return rank(query,vector,selected.docs,selected.movies,150,{interpretation:selected.interpretation,dialogueCorpus:selected.dialogueCorpus,phrases:selected.phrases});
  },
  close(){retrieval.close();catalogue.close();index.close();}
 };
}
