import React from "react";
import { splitMessageLinks } from "../utils/manchatLinks.mjs";

export default function ManChatLinkText({ text }) {
  return splitMessageLinks(text).map((part, index) => part.href ? (
    <a key={index} href={part.href} target="_blank" rel="noopener noreferrer"
       title={part.href} onClick={event => event.stopPropagation()}
       style={{color:"inherit", textDecoration:"underline", fontWeight:500, overflowWrap:"anywhere"}}>
      {part.text}
    </a>
  ) : <React.Fragment key={index}>{part.text}</React.Fragment>);
}
