import React from "react";

/** The same vector asset is used in the pairing dialog and browser favicon. */
export function AppLogo({className}:{className?:string;variant?:string;animation?:string;interactive?:boolean}){
 return <img className={className} src="/markbot-icon.svg" alt="" aria-hidden="true" width={36} height={36}/>;
}
