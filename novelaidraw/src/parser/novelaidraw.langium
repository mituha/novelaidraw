grammar Novelaidraw

entry Diagram:
    RelationDiagram | FamilyDiagram | FloorDiagram | MapDiagram | PanelDiagram | RadarDiagram;

RelationDiagram:
    'relation' ';'*
    statements+=RelationStatement*;

FamilyDiagram:
    'family' ';'*
    statements+=FamilyStatement*;

FloorDiagram:
    'floor' ';'*
    statements+=FloorStatement*;

RelationStatement:
    GroupDecl | NoteDecl | WhoDecl | RelationEntityStatement;

GroupDecl:
    'group' names+=NodeRef (','? names+=NodeRef)* (attrs=AttributeBlock)? ';'* '{' ';'*
        statements+=RelationStatement*
    '}' ';'*;

WhoDecl:
    ('who' | 'person') names+=NodeRef (','? names+=NodeRef)* (
        (attrs=AttributeBlock ';'+)
        | (';'* attrs=PropertyBlock ';'*)
        | ';'+
    );

RelationEntityStatement:
    names+=NodeRef (
        (arrow=RelationArrow target=NodeRef (':' edgeLabel=LabelValue)? (edgeAttrs=AttributeBlock)? ';'+)
        | ((','? names+=NodeRef)* (
            (attrs=AttributeBlock ';'+)
            | (';'* attrs=PropertyBlock ';'*)
            | ';'+
        ))
    );

FamilyStatement:
    NoteDecl | WhoDecl | FamilyEntityStatement;

FamilyEntityStatement:
    names+=NodeRef (
        (marriage=MarriageOp partner=NodeRef (childOp=ParentChildOp children+=NodeRef (','? children+=NodeRef)*)? ';'+)
        | (childOp=ParentChildOp children+=NodeRef (','? children+=NodeRef)* ';'+)
        | ((','? names+=NodeRef)* (
            (attrs=AttributeBlock ';'+)
            | (';'* attrs=PropertyBlock ';'*)
            | ';'+
        ))
    );

FloorStatement:
    RoomDecl | DoorDecl | WindowDecl | ItemDecl | PersonDecl | NoteDecl | FloorEntityStatement;

RoomDecl:
    'room' names+=NodeRef (','? names+=NodeRef)* (attrs=AttributeBlock)? (
        ';'+
        | (';'* '{' ';'* statements+=RoomInnerStatement* '}' ';'*)
    );

RoomInnerStatement:
    DoorDecl | WindowDecl | ItemDecl | PersonDecl | NoteDecl;

DoorDecl:
    'door' (names+=NodeRef (','? names+=NodeRef)*)? (
        (attrs=AttributeBlock ';'+)
        | (';'* attrs=PropertyBlock ';'*)
        | ';'+
    );

WindowDecl:
    'window' (names+=NodeRef (','? names+=NodeRef)*)? (
        (attrs=AttributeBlock ';'+)
        | (';'* attrs=PropertyBlock ';'*)
        | ';'+
    );

ItemDecl:
    'item' names+=NodeRef (','? names+=NodeRef)* (
        (attrs=AttributeBlock ';'+)
        | (';'* attrs=PropertyBlock ';'*)
        | ';'+
    );

PersonDecl:
    ('person' | 'who') names+=NodeRef (','? names+=NodeRef)* (
        (attrs=AttributeBlock ';'+)
        | (';'* attrs=PropertyBlock ';'*)
        | ';'+
    );

NoteDecl:
    'note' (
        ('for' target=NodeRef ((':' text=LabelValue) | text=STRING) (attrs=AttributeBlock)?)
        | (id=ID ((':' text=LabelValue) | text=STRING) (attrs=AttributeBlock)?)
        | (':' text=LabelValue (attrs=AttributeBlock)?)
        | (text=STRING (attrs=AttributeBlock)?)
    ) ';'+;

FloorEntityStatement:
    names+=NodeRef (
        ('--' target=NodeRef (':' (connType=IdentifierOrKeyword | edgeLabel=STRING))? (edgeAttrs=AttributeBlock)? ';'+)
        | (arrow=RelationArrow target=NodeRef (':' edgeLabel=LabelValue)? (edgeAttrs=AttributeBlock)? ';'+)
        | ((','? names+=NodeRef)* (
            (attrs=AttributeBlock ';'+)
            | (';'* attrs=PropertyBlock ';'*)
            | ';'+
        ))
    );

MapDiagram:
    'map' ';'*
    statements+=MapStatement*;

MapStatement:
    MapGroupDecl | MapPathDecl | NoteDecl | MapEntityStatement;

MapGroupDecl:
    'group' names+=NodeRef (','? names+=NodeRef)* (attrs=AttributeBlock)? (
        ';'+
        | (';'* '{' ';'* statements+=MapStatement* '}' ';'*)
    );

MapPathDecl:
    'path' names+=NodeRef (','? names+=NodeRef)* (
        (attrs=AttributeBlock ';'+)
        | (';'* attrs=PropertyBlock ';'*)
        | ';'+
    );

MapEntityStatement:
    names+=NodeRef (
        ('--' targets+=NodeRef ('--' targets+=NodeRef)* (':' (connType=IdentifierOrKeyword | edgeLabel=STRING))? (edgeAttrs=AttributeBlock)? ';'+)
        | (arrow=RelationArrow target=NodeRef (':' edgeLabel=LabelValue)? (edgeAttrs=AttributeBlock)? ';'+)
        | ((','? names+=NodeRef)* (
            (attrs=AttributeBlock ';'+)
            | (';'* attrs=PropertyBlock ';'*)
            | ';'+
        ))
    );

PanelDiagram:
    'panel' ';'*
    statements+=PanelStatement*;

PanelStatement:
    PanelGroupDecl | NoteDecl | PanelEntityStatement;

PanelGroupDecl:
    'group' names+=NodeRef (','? names+=NodeRef)* (attrs=AttributeBlock)? ';'* '{' ';'*
        statements+=PanelStatement*
    '}' ';'*;

PanelEntityStatement:
    names+=NodeRef (
        (arrow=RelationArrow target=NodeRef (targetLabel=STRING)? (':' edgeLabel=LabelValue)? (edgeAttrs=AttributeBlock)? ';'+)
        | ('--' target=NodeRef (targetLabel=STRING)? (':' edgeLabel=LabelValue)? (edgeAttrs=AttributeBlock)? ';'+)
        | ((','? names+=NodeRef)* (
            (attrs=AttributeBlock ';'+)
            | (';'* attrs=PropertyBlock ';'*)
            | ';'+
        ))
    );

RadarDiagram:
    'radar' ';'*
    statements+=RadarStatement*;

RadarStatement:
    RadarExplicitGroupDecl | NoteDecl | RadarEntryStatement;

RadarExplicitGroupDecl:
    'group' names+=NodeRef (','? names+=NodeRef)* (attrs=AttributeBlock)? ';'* '{' ';'*
        axes+=RadarAxisDecl*
    '}' ';'*;

RadarEntryStatement:
    names+=NodeRef (
        (':' value=NUMBER_LIT (axisAttrs=AttributeBlock)? ';'+)
        | ((','? names+=NodeRef)* (groupAttrs=AttributeBlock)? ';'* '{' ';'*
            axes+=RadarAxisDecl*
          '}' ';'*)
    );

RadarAxisDecl:
    label=LabelValue ':' value=NUMBER_LIT (attrs=AttributeBlock)? ';'+;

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
    ('[' entries+=AttributeEntry (',' entries+=AttributeEntry)* ','? ']')
    | (entries+=ExplicitAttributeEntry (','? entries+=ExplicitAttributeEntry)*);

PropertyBlock infers AttributeBlock:
    '{' ';'* (entries+=ExplicitAttributeEntry (',' | ';')*)* '}';

AttributeEntry:
    (key=IdentifierOrKeyword ':')? value=AttrValue;

ExplicitAttributeEntry infers AttributeEntry:
    key=IdentifierOrKeyword ':' value=AttrValue;

AttrValue returns string:
    STRING | IdentifierOrKeyword | OpenDirection | DirectionHyphen | StairShapeHyphen | DIM_LIT | NUMBER_LIT;

OpenDirection returns string:
    'in-left' | 'in-right' | 'out-left' | 'out-right';

DirectionHyphen returns string:
    'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';

StairShapeHyphen returns string:
    'stairs-u' | 'stairs-l';

IdentifierOrKeyword returns string:
    ID | 'room' | 'door' | 'window' | 'item' | 'person' | 'who' | 'note' | 'group' | 'path' | 'relation' | 'family' | 'floor' | 'map' | 'panel' | 'radar';

hidden terminal WS: /\s+/;
hidden terminal SL_COMMENT: /\/\/[^\n\r]*/;

terminal DIM_LIT: /[0-9]+(\.[0-9]+)?x[0-9]+(\.[0-9]+)?/;
terminal ID: /[0-9]*[a-zA-Z_|｜《\u3040-\u309f\u30a0-\u30ff\uff65-\uff9f\u4e00-\u9fcf\u3400-\u4dbf々〇][a-zA-Z0-9_|｜《》\u3040-\u309f\u30a0-\u30ff\uff65-\uff9f\u4e00-\u9fcf\u3400-\u4dbf々〇]*/;
terminal NUMBER_LIT: /-?[0-9]+(\.[0-9]+)?/;
terminal STRING: /"(\\.|[^"\\])*"|'(\\.|[^'\\])*'/;
