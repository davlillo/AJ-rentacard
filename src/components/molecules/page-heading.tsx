// The one title of a screen: what it is, one useful sentence when it adds something, and its actions.
export function PageHeading({title,description,actions}:{
  eyebrow?:string;title:React.ReactNode;description?:React.ReactNode;actions?:React.ReactNode;variant?:'module'|'identity';
}){
  return <header className="page-heading"><div className="page-heading-intro"><h1>{title}</h1>{description&&<p>{description}</p>}</div>
    {actions&&<div className="heading-actions">{actions}</div>}</header>;
}
