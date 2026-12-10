import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HomeTendedRow } from '../src/components/HomeTendedRow.tsx';

const props = {rhythmId:'daily',title:'Daily connection',prioritized:false,early:true,timeLabel:'Tended 1:46 pm',expanded:false,panelId:'details',onToggle:vi.fn()};
afterEach(() => {cleanup();vi.restoreAllMocks();vi.unstubAllGlobals();});
function geometry(copyWidth:number,metaWidth:number,titleWidth:number) {
  vi.spyOn(HTMLElement.prototype,'clientWidth','get').mockImplementation(function(this:HTMLElement){return this.classList.contains('home-today-plan__row-copy')?copyWidth:0;});
  vi.spyOn(HTMLElement.prototype,'offsetWidth','get').mockImplementation(function(this:HTMLElement){return this.classList.contains('home-today-plan__meta')?metaWidth:0;});
  vi.spyOn(HTMLElement.prototype,'getBoundingClientRect').mockImplementation(function(this:HTMLElement){return {width:this.classList.contains('home-today-plan__title')?titleWidth:0,height:20,top:0,left:0,right:titleWidth,bottom:20,x:0,y:0,toJSON(){return {};}};});
}
describe('Home tended row fitting',()=>{
  it('shows only the time, groups EARLY with it, and keeps expansion behavior',()=>{
    geometry(340,90,170);render(<HomeTendedRow {...props}/>);
    const row=screen.getByRole('button',{name:/Daily connection, Tended/});
    expect(row.textContent).not.toContain('Tended');
    expect(screen.getByText('1:46 pm').parentElement).toBe(screen.getByText('EARLY').parentElement);
    expect(row.className).not.toContain('row--two-lines');
    fireEvent.click(row);expect(props.onToggle).toHaveBeenCalled();
  });
  it.each([1,1.125,1.25])('uses a second line below the 60%% title budget at scale %s',scale=>{
    geometry(280*scale,100*scale,400*scale);render(<HomeTendedRow {...props}/>);
    expect(screen.getByRole('button').className).toContain('row--two-lines');
    expect(screen.getByText('Daily connection')).toBeTruthy();
    expect(screen.getByText('1:46 pm')).toBeTruthy();
    expect(document.querySelectorAll('.home-today-plan__title')).toHaveLength(1);
  });
  it('remeasures on resize and returns to one line when sufficient room is available',()=>{
    let width=240;geometry(width,100,300);
    const clientWidth=vi.spyOn(HTMLElement.prototype,'clientWidth','get').mockImplementation(function(this:HTMLElement){return this.classList.contains('home-today-plan__row-copy')?width:0;});
    render(<HomeTendedRow {...props}/>);expect(screen.getByRole('button').className).toContain('row--two-lines');
    width=500;fireEvent(window,new Event('resize'));
    expect(screen.getByRole('button').className).not.toContain('row--two-lines');
    expect(clientWidth).toHaveBeenCalled();
  });
});
