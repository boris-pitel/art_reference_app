import {parseHtml,text} from '../providers/dafilms/html.js';
export const clean=value=>text(parseHtml(value||''));
export function normalizeProko(course,pricing,checkedAt){
 if(course.type!=='course'||course.course_type!=='course'||!course.id||!course.title||!course.slug||course.unlisted)throw new Error('Invalid public Proko course');
 if(!/^[a-z0-9-]+$/.test(course.slug))throw new Error('Invalid Proko slug');
 const lessonCount=course.published_lessons_count,freeLessonCount=course.free_lessons_count;
 for(const n of [lessonCount,freeLessonCount])if(!Number.isInteger(n)||n<0)throw new Error('Invalid lesson count');
 if(freeLessonCount>lessonCount)throw new Error('Free lesson count exceeds total');
 const price=course.selling===false?null:pricing?.meta?.full?.total?.total;
 const names=[course.owner?.name,...(course.guest_instructors_resources||[]).map(r=>r.name||r.user?.name)].filter(Boolean);
 return {providerId:'proko',externalId:course.id,title:course.title,instructors:[...new Set(names)],levels:(course.skill_levels||[]).map(s=>s.name),description:clean(course.description||course.short_description),summary:clean(course.short_description),lessonCount,freeLessonCount,durationSeconds:Number.isFinite(course.duration)&&course.duration>0?course.duration:null,captions:(course.captions||[]).map(c=>c.language),access:Number.isFinite(price)?(price>0?'paid':'free'):(course.has_premium_content?'paid':'free'),selling:!!course.selling,price:Number.isFinite(price)?price:null,currency:Number.isFinite(price)?'USD':null,posterUrl:course.cover_image?.signature?'https://img-resizer.proko.com/resize/course/cover_image/368x207x1/'+course.cover_image.signature:null,url:'https://www.proko.com/course/'+course.slug,status:course.status,publishedAt:course.published_at||null,checkedAt};
}
export function reconcileProko(pages){
 const seen=new Set(),courses=[],excluded=[];let total=null,offset=0;
 for(const page of pages){const paging=page.meta?.paging;if(!Array.isArray(page.data)||!paging||!Number.isInteger(paging.total_count)||paging.offset_value!==offset)throw new Error('Invalid Proko pagination');
 if(total!==null&&total!==paging.total_count)throw new Error('Proko catalogue total changed');total=paging.total_count;
 const details=new Map((page.meta.courses?.data||[]).map(c=>[c.id,c]));
 for(const item of page.data){if(seen.has(item.id))throw new Error('Duplicate Proko product');seen.add(item.id);if(item.type==='bundle'){excluded.push({id:item.id,reason:'Bundle duplicates individual courses'});continue;}const course=details.get(item.id);if(item.type!=='course'||!course)throw new Error('Missing Proko course metadata');courses.push(course);}
 offset+=page.data.length;if(!page.data.length&&offset<total)throw new Error('Empty Proko page');
 }
 if(total===null||offset!==total)throw new Error('Incomplete Proko catalogue');return {total,courses,excluded};
}
