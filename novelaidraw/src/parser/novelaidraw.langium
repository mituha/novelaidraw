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
    GroupDecl | NoteDecl | RelationIdentifierStatement;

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
    NoteDecl | FamilyIdentifierStatement;

FamilyIdentifierStatement:
    id=ID (
        (marriage=MarriageOp partner=ID (childOp=ParentChildOp children+=ID (',' children+=ID)*)?)
        | (childOp=ParentChildOp children+=ID (',' children+=ID)*)
        | (displayName=STRING (attrs=AttributeBlock)?)
        | (attrs=AttributeBlock)
    )?;

FloorStatement:
    RoomDecl | WindowDecl | ItemDecl | PersonDecl | NoteDecl | FloorIdentifierStatement;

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
        ('for' target=ID text=STRING (attrs=AttributeBlock)?)
        | (id=ID text=STRING (attrs=AttributeBlock)?)
        | (text=STRING (attrs=AttributeBlock)?)
    );

FloorIdentifierStatement:
    id=ID (
        ('--' target=ID (':' (connType=IdentifierOrKeyword | edgeLabel=STRING))? (edgeAttrs=AttributeBlock)?)
        | (arrow=RelationArrow target=ID (':' edgeLabel=STRING)? (edgeAttrs=AttributeBlock)?)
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
    key=IdentifierOrKeyword ':' value=AttrValue;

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
terminal NUMBER_LIT: /-?[0-9]+(\.[0-9]+)?/;
terminal ID: /[a-zA-Z_][a-zA-Z0-9_]*/;
terminal STRING: /"(\\.|[^"\\])*"|'(\\.|[^'\\])*'/;
