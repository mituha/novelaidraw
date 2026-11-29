grammar Novelaidraw

entry Diagram:
    RelationDiagram | FamilyDiagram | FloorDiagram;

RelationDiagram:
    'relation'
    statements+=RelationStatement*;

FamilyDiagram:
    'family'
    statements+=FamilyStatement*;

FloorDiagram:
    'floor'
    statements+=FloorStatement*;

RelationStatement:
    GroupDecl | NoteDecl | RelationIdentifierStatement | RelationStringStatement;

GroupDecl:
    'group' id=ID (label=STRING)? '{'
        statements+=RelationStatement*
    '}';

RelationIdentifierStatement:
    id=ID (
        (arrow=RelationArrow target=NodeRef (':' edgeLabel=LabelValue)? (edgeAttrs=AttributeBlock)?)
        | (displayName=STRING (attrs=AttributeBlock)?)
        | (attrs=AttributeBlock)
    )?;

RelationStringStatement:
    id=STRING arrow=RelationArrow target=NodeRef (':' edgeLabel=LabelValue)? (edgeAttrs=AttributeBlock)?;

FamilyStatement:
    NoteDecl | FamilyIdentifierStatement | FamilyStringStatement;

FamilyIdentifierStatement:
    id=ID (
        (marriage=MarriageOp partner=NodeRef (childOp=ParentChildOp children+=NodeRef (',' children+=NodeRef)*)?)
        | (childOp=ParentChildOp children+=NodeRef (',' children+=NodeRef)*)
        | (displayName=STRING (attrs=AttributeBlock)?)
        | (attrs=AttributeBlock)
    )?;

FamilyStringStatement:
    id=STRING (
        (marriage=MarriageOp partner=NodeRef (childOp=ParentChildOp children+=NodeRef (',' children+=NodeRef)*)?)
        | (childOp=ParentChildOp children+=NodeRef (',' children+=NodeRef)*)
    );

FloorStatement:
    RoomDecl | WindowDecl | ItemDecl | PersonDecl | NoteDecl | FloorIdentifierStatement | FloorStringStatement;

RoomDecl:
    'room' id=ID (label=STRING)? (attrs=AttributeBlock)? ('{'
        statements+=RoomInnerStatement*
    '}')?;

RoomInnerStatement:
    WindowDecl | ItemDecl | PersonDecl | NoteDecl;

WindowDecl:
    'window' (
        (id=ID (label=STRING)? (attrs=AttributeBlock)?)
        | (label=STRING (attrs=AttributeBlock)?)
        | (attrs=AttributeBlock)
    )?;

ItemDecl:
    'item' id=ID (label=STRING)? (attrs=AttributeBlock)?;

PersonDecl:
    'person' id=ID (label=STRING)? (attrs=AttributeBlock)?;

NoteDecl:
    'note' (
        ('for' target=NodeRef ((':' text=LabelValue) | text=STRING) (attrs=AttributeBlock)?)
        | (id=ID ((':' text=LabelValue) | text=STRING) (attrs=AttributeBlock)?)
        | (':' text=LabelValue (attrs=AttributeBlock)?)
        | (text=STRING (attrs=AttributeBlock)?)
    );

FloorIdentifierStatement:
    id=ID (
        ('--' target=NodeRef (':' (connType=IdentifierOrKeyword | edgeLabel=STRING))? (edgeAttrs=AttributeBlock)?)
        | (arrow=RelationArrow target=NodeRef (':' edgeLabel=LabelValue)? (edgeAttrs=AttributeBlock)?)
        | (displayName=STRING (attrs=AttributeBlock)?)
        | (attrs=AttributeBlock)
    )?;

FloorStringStatement:
    id=STRING (
        ('--' target=NodeRef (':' (connType=IdentifierOrKeyword | edgeLabel=STRING))? (edgeAttrs=AttributeBlock)?)
        | (arrow=RelationArrow target=NodeRef (':' edgeLabel=LabelValue)? (edgeAttrs=AttributeBlock)?)
    );

NodeRef returns string:
    ID | STRING;

LabelValue returns string:
    STRING | IdentifierOrKeyword;

RelationArrow returns string:
    '-->' | '==>' | '<-->' | '-.->' | '---';

MarriageOp returns string:
    '===' | '=.=';

ParentChildOp returns string:
    '->' | '-.->';

AttributeBlock:
    '[' entries+=AttributeEntry (',' entries+=AttributeEntry)* ','? ']';

AttributeEntry:
    (key=IdentifierOrKeyword ':')? value=AttrValue;

AttrValue returns string:
    STRING | IdentifierOrKeyword | OpenDirection | DIM_LIT | NUMBER_LIT;

OpenDirection returns string:
    'in-left' | 'in-right' | 'out-left' | 'out-right';

IdentifierOrKeyword returns string:
    ID | 'room' | 'window' | 'item' | 'person' | 'note' | 'group' | 'relation' | 'family' | 'floor';

hidden terminal WS: /\s+/;
hidden terminal HASH_COMMENT: /#[^\n\r]*/;
hidden terminal SL_COMMENT: /\/\/[^\n\r]*/;

terminal DIM_LIT: /[0-9]+x[0-9]+/;
terminal ID: /[0-9]*[a-zA-Z_|｜《\u3040-\u309f\u30a0-\u30ff\uff65-\uff9f\u4e00-\u9fcf\u3400-\u4dbf々〇][a-zA-Z0-9_|｜《》\u3040-\u309f\u30a0-\u30ff\uff65-\uff9f\u4e00-\u9fcf\u3400-\u4dbf々〇]*/;
terminal NUMBER_LIT: /-?[0-9]+(\.[0-9]+)?/;
terminal STRING: /"(\\.|[^"\\])*"|'(\\.|[^'\\])*'/;
