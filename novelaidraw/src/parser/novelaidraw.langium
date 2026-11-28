grammar Novelaidraw

entry Diagram:
    RelationDiagram | FamilyDiagram;

RelationDiagram:
    'relation'
    statements+=RelationStatement*;

FamilyDiagram:
    'family'
    statements+=FamilyStatement*;

RelationStatement:
    GroupDecl | RelationIdentifierStatement;

GroupDecl:
    'group' id=ID (label=STRING)? '{'
        statements+=RelationStatement*
    '}';

RelationIdentifierStatement:
    id=ID (
        (arrow=RelationArrow target=ID (':' edgeLabel=STRING)? (edgeAttrs=AttributeBlock)?)
        | (displayName=STRING (attrs=AttributeBlock)?)
        | (attrs=AttributeBlock)
    )?;

FamilyStatement:
    FamilyIdentifierStatement;

FamilyIdentifierStatement:
    id=ID (
        (marriage=MarriageOp partner=ID (childOp=ParentChildOp children+=ID (',' children+=ID)*)?)
        | (childOp=ParentChildOp children+=ID (',' children+=ID)*)
        | (displayName=STRING (attrs=AttributeBlock)?)
        | (attrs=AttributeBlock)
    )?;

RelationArrow returns string:
    '-->' | '==>' | '<-->' | '-.->' | '---';

MarriageOp returns string:
    '===' | '=.=';

ParentChildOp returns string:
    '->' | '-.->';

AttributeBlock:
    '[' entries+=AttributeEntry (',' entries+=AttributeEntry)* ','? ']';

AttributeEntry:
    key=ID ':' value=AttrValue;

AttrValue returns string:
    STRING | ID | NUMBER_LIT;

hidden terminal WS: /\s+/;
hidden terminal HASH_COMMENT: /#[^\n\r]*/;
hidden terminal SL_COMMENT: /\/\/[^\n\r]*/;

terminal ID: /[a-zA-Z_][a-zA-Z0-9_]*/;
terminal NUMBER_LIT: /-?[0-9]+(\.[0-9]+)?/;
terminal STRING: /"(\\.|[^"\\])*"|'(\\.|[^'\\])*'/;
