// Normalized anatomical landmarks for INITIAL outer forms only. Local +x
// is distal and -y is buccal. The caller mirrors contralateral quadrants.
// Heights are shape coefficients, never patient measurements.
export function gaussian(x:number, y:number, cx:number, cy:number, sx:number, sy=sx) {
    return Math.exp(-.5*(((x-cx)/sx)**2+((y-cy)/sy)**2));
}

// A soft ridge or sulcus, fading at each end. Coordinates rotate with the
// landmark instead of forcing every fissure onto the principal axes.
function band(x:number, y:number, ax:number, ay:number, bx:number, by:number, width:number) {
    const dx=bx-ax, dy=by-ay;
    const t=Math.min(1,Math.max(0,((x-ax)*dx+(y-ay)*dy)/(dx*dx+dy*dy)));
    return gaussian(x,y,ax+t*dx,ay+t*dy,width)*(.38+.62*Math.sin(t*Math.PI));
}

function maxillaryMolar(x:number,y:number,digit:number) {
    const distal = digit===6 ? 1 : digit===7 ? .82 : .74;
    const mesiolingual = .255*gaussian(x,y,-.40,.415,.256,.25);
    const mesiobuccal = .232*gaussian(x,y,-.47,-.432,.243,.252);
    const distobuccal = .217*gaussian(x,y,.397,-.43,.244,.236);
    const distolingual = .185*distal*gaussian(x,y,.455,.354,.214,.209);
    // The oblique ridge connects the mesiolingual and distobuccal inclines.
    const oblique = .062*band(x,y,-.30,.38,.399,-.30,.119);
    const central = .063*gaussian(x,y,-.235,-.035,.126,.105)
        +.048*band(x,y,-.64,.015,-.045,-.076,.057)
        +.044*band(x,y,-.04,-.068,-.052,-.67,.055);
    const distalFossa = .038*gaussian(x,y,.31,.164,.112,.094)
        +.042*band(x,y,.56,-.015,.11,.32,.056)
        +.037*band(x,y,.11,.32,.058,.685,.06);
    const marginal = .052*gaussian(x,y,-.725,.005,.107,.29)
        +.041*gaussian(x,y,.712,-.02,.106,.24);
    return mesiolingual+mesiobuccal+distobuccal+distolingual+oblique+marginal-central-distalFossa;
}

function mandibularSecondMolar(x:number,y:number,digit:number) {
    const distal=digit===7?1:.9;
    const buccal=.217*gaussian(x,y,-.448,-.43,.265,.254)
        +.201*distal*gaussian(x,y,.421,-.436,.254,.246);
    const lingual=.249*gaussian(x,y,-.405,.438,.26,.248)
        +.227*distal*gaussian(x,y,.41,.42,.25,.246);
    const cross=.052*band(x,y,-.66,-.02,.65,.035,.064)
        +.046*band(x,y,.01,-.65,-.024,.64,.059);
    const pit=.023*gaussian(x,y,-.022,.01,.104);
    const shoulders=.04*(gaussian(x,y,-.7,.005,.112,.265)+gaussian(x,y,.69,.012,.11,.244));
    return buccal+lingual+shoulders-cross-pit;
}

function premolar(x:number,y:number,upper:boolean,digit:number) {
    const first=digit===4;
    const buccal=.268*gaussian(x,y,upper&&first?.058:-.032,-.43,.296,.251);
    const marginal=.054*gaussian(x,y,-.61,-.01,.118,.305)
        +.05*gaussian(x,y,.611,-.005,.116,.28);
    const pits=.044*(gaussian(x,y,-.414,.014,.09,.065)+gaussian(x,y,.405,.015,.088,.072));
    if(upper) {
        const lingual=(first?.216:.25)*gaussian(x,y,-.064,.442,.283,.242);
        const limit=first?.44:.31;
        return buccal+lingual+marginal-pits
            -.067*band(x,y,-limit,.018,limit,.012,.06)
            -(first?.033:.014)*band(x,y,-.444,.02,-.645,.201,.056);
    }
    if(first) {
        // A small lingual cusp and prominent transverse ridge leave two pits.
        return buccal+.153*gaussian(x,y,.045,.473,.244,.202)+marginal-pits
            +.044*band(x,y,-.03,-.29,.042,.342,.127)
            -.036*band(x,y,-.40,.026,-.56,.43,.058);
    }
    // Three-cusp variant with a bifurcating lingual groove.
    return buccal+.215*gaussian(x,y,-.295,.407,.211,.225)
        +.177*gaussian(x,y,.323,.424,.207,.211)+marginal-pits
        -.051*band(x,y,-.441,-.047,.027,.059,.06)
        -.044*band(x,y,.027,.059,.448,-.034,.057)
        -.048*band(x,y,.027,.059,.046,.62,.054);
}

export function posteriorRelief(x:number,y:number,upper:boolean,digit:number) {
    if(digit<6)return premolar(x,y,upper,digit);
    return upper?maxillaryMolar(x,y,digit):mandibularSecondMolar(x,y,digit);
}

export function anteriorRelief(x:number,y:number,upper:boolean,digit:number) {
    const canine=digit===3;
    const cingulum=(upper?.084:.074)*gaussian(x,y,.055,.61,.312,.177);
    const margins=.066*gaussian(x,y,-.682,.245,.143,.302)+.054*gaussian(x,y,.65,.279,.162,.292);
    const fossa=.035*gaussian(x,y,.028,.333,.35,.113);
    if(canine) {
        const tip=.339*gaussian(x,y,-.095,-.105,.429,.285);
        const ridge=.074*band(x,y,-.085,.024,.046,.578,.104);
        return tip+cingulum+margins+ridge-fossa;
    }
    const distalRound=(digit===2?.093:.046)*Math.max(x,0)**2;
    const edge=Math.exp(-.5*((y+.095-.056*x*x)/.216)**2);
    const lobes=.009*Math.cos(x*Math.PI*3)*edge;
    return (.317-.11*x*x-distalRound)*edge+lobes+cingulum+margins-fossa;
}

// The cervical boundary is unchanged. Only the coronal part tapers and
// develops lobes. Both the wall and its adjoining occlusal ring use this map.
export function crownOutline(x:number,y:number,upper:boolean,digit:number) {
    if(digit<=3) {
        const canine=digit===3;
        const labial=gaussian(x,y,-.09,-.91,.218,.25);
        return {
            x:x*(1.015-.123*y-.048*Math.max(x,0)*Math.abs(y)),
            y:y*((canine?.817:.724)+(canine?.152:.078)*labial-.085*x*x),
        };
    }
    if(digit<=5) {
        return {x:x*(.936-.072*y),y:y*(1.018-.042*x+.047*gaussian(x,y,0,-1,.26))};
    }
    const distal=Math.max(x,0);
    const palatalReduction=upper&&digit>6?.17*distal*Math.max(y,0):0;
    const buccalGroove=upper||digit>6 ? .032*gaussian(x,y,0,-.97,.105,.196)
        : .026*(gaussian(x,y,-.266,-.95,.088,.191)+gaussian(x,y,.321,-.94,.091,.19));
    return {
        x:x*(1-palatalReduction),
        y:y*(1-(upper?.085:digit===6?.14:.064)*x-palatalReduction-buccalGroove),
    };
}
