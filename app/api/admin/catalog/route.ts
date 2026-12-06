import { auth } from "../../../../auth";
import { prisma } from "../../../../lib/prisma";
import { addToCatalog } from "../../../../lib/catalog";
import { z } from "zod";

const schema=z.object({
 title:z.string().trim().min(2).max(200),
 author:z.string().trim().min(2).max(200),
 isbn:z.string().trim().max(25).optional(),
 publisher:z.string().trim().max(200).optional(),
 category:z.string().trim().max(80).optional(),
 coverUrl:z.union([z.literal(""),z.string().url().max(1500)]).optional(),
 totalPages:z.number().int().min(0).max(100000).default(0)
});
async function isAdmin(){
 const session=await auth();
 if(!session?.user?.id)return false;
 const user=await prisma.user.findUnique({where:{id:session.user.id},select:{email:true}});
 return Boolean(process.env.LIO_ADMIN_EMAIL && user?.email.toLowerCase()===process.env.LIO_ADMIN_EMAIL.trim().toLowerCase());
}
export async function GET(request:Request){
 if(!await isAdmin())return Response.json({error:"Acesso restrito."},{status:403});
 const q=new URL(request.url).searchParams.get("q")?.trim().slice(0,120)||"";
 const books=await prisma.catalogBook.findMany({where:q?{OR:[{title:{contains:q,mode:"insensitive"}},{author:{contains:q,mode:"insensitive"}},{isbn:{contains:q,mode:"insensitive"}}]}:{},take:100,orderBy:{createdAt:"desc"}});
 return Response.json(books);
}
export async function POST(request:Request){
 if(!await isAdmin())return Response.json({error:"Acesso restrito."},{status:403});
 const parsed=schema.safeParse(await request.json().catch(()=>null));
 if(!parsed.success)return Response.json({error:"Confira os dados do livro."},{status:400});
 try{
  await addToCatalog(parsed.data);
  return Response.json({ok:true},{status:201});
 }catch(error){console.error("Falha no cadastro administrativo",error);return Response.json({error:"Não foi possível adicionar o livro."},{status:500});}
}

type CatalogParams={params:Promise<{id:string}>};
export async function PATCH(request:Request,context:CatalogParams){
 if(!await isAdmin())return Response.json({error:"Acesso restrito."},{status:403});
 const {id}=await context.params;
 const parsed=schema.safeParse(await request.json().catch(()=>null));
 if(!parsed.success)return Response.json({error:"Confira os dados do livro."},{status:400});
 const data=parsed.data;
 const isbn=(data.isbn||"").replace(/[^0-9X]/gi,"").toUpperCase()||null;
 const publisher=data.publisher?.trim()||null;
 const totalPages=data.totalPages>0?data.totalPages:null;
 const fingerprint=[data.title.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim(),data.author.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim(),(publisher||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim(),totalPages||""].join("|").slice(0,800);
 try{
  const current=await prisma.catalogBook.findUnique({where:{id}});
  if(!current)return Response.json({error:"Livro não encontrado no catálogo."},{status:404});
  if(isbn){const duplicate=await prisma.catalogBook.findUnique({where:{isbn}});if(duplicate&&duplicate.id!==id)return Response.json({error:"Este ISBN já pertence a outro livro do catálogo."},{status:409});}
  const duplicateEdition=await prisma.catalogBook.findUnique({where:{fingerprint}});
  if(duplicateEdition&&duplicateEdition.id!==id)return Response.json({error:"Já existe uma edição com esses dados no catálogo."},{status:409});
  const book=await prisma.catalogBook.update({where:{id},data:{fingerprint,isbn,title:data.title.trim(),author:data.author.trim(),publisher,category:data.category?.trim()||null,coverUrl:data.coverUrl||null,totalPages}});
  return Response.json(book);
 }catch(error){console.error("Falha ao editar livro do catálogo",error);return Response.json({error:"Não foi possível atualizar o livro."},{status:500});}
}
