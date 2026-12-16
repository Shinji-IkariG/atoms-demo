// Input is normalized approvedWork. Only explicit restrictions name a closed
// set. Examples, publishing frequency and ordinary channel mentions do not.
const restriction = /(?:发布)?渠道\s*(?::\s*)?(?:仅限于?|限定为|限制为|只(?:能)?(?:使用|用|选|保留|允许|支持|有)|仅(?:使用|用|保留|支持)|改为|改成|不限|不限制)|(?:仅|只)(?:能)?发布到|\b(?:publishing |publication |distribution )?channels?\s*(?::\s*)?(?:(?:are |is )?(?:limited to|restricted to|only|unrestricted)|changed? to)\b|\bonly (?:publishing )?channels? (?:is|are)\b|\bonly publish (?:on|to)\b/g
const negative = /(?:不要|不用|不再使用|排除|去掉|移除|不含|而非|\bnot\b|\bexclude\b|\binstead of\b|\bwithout\b)/
const prose = /^(?:全部|全程|手动发布|自动发布|用于|作为|一个|一种|可配置|for |when |if |with |one channel|并|支持|允许|提供|可选|需要|保留|编辑|生成|按|不|例如|比如|如:|包括|such as\b|for example\b|including\b)|等(?:渠道)?$|[?:]/

// Protect quoted labels before parsing punctuation, conjunctions and examples.
const quoted=/"[^"\n]+"|(?<![a-z])'[^'\n]+'|“[^”\n]+”|‘[^’\n]+’|「[^」\n]+」|『[^』\n]+』|《[^》\n]+》/g
const platform=/^(?:微信公众号|公众号|微信|微信视频号|视频号|知乎|小红书|微博|抖音|快手|b站|哔哩哔哩|今日头条|头条|官网|博客|邮件|简报|rss|blog|youtube|linkedin|instagram|facebook|twitter|x|tiktok|\u0000\d+\u0000)$/
const clause=/排期|日历|支持|功能|保存|展示|管理|提醒|定时|每天|每周|每月|每日|每晚|每次|发布频率|角色|权限|负责|可以|(?:要|需)能|\b(?:weekdays?|weekends?|(?:mon|tues|wednes|thurs|fri|satur|sun)days?|daily|weekly|monthly|hourly|every|once|twice|per|on|at|during|after|before|publish|posts?|schedule|frequency|must|should|can|to|for|with)\b/
const roleScope=/(?:角色|管理员|运营者?|编辑者?|作者|访客|成员|用户|\b(?:admins?|editors?|authors?|users?))\s*(?:的|可用|可选|可见|:|'s)?\s*$/

function names(value:string, labels:string[]) {
  const result:string[]=[]
  for (const item of value.split(/、|以及|\s+[和与及]\s+|\band\b|\s+\/\s+/)) {
    const word=item.trim()
    const parts=word.split(/(?<=\S)[和与及](?=\S)/).map(part=>part.trim())
    // Unspaced conjunctions can be part of a brand. Only split clear pairs.
    if (parts.length>1 && !parts.every(part=>platform.test(part))) return
    for (const part of parts) {
      const label=/^\u0000(\d+)\u0000$/.exec(part)
      const name=label ? labels[Number(label[1])] : part
      if (!name || name.length>32 || (!label && (prose.test(name) || clause.test(name) || /[\u0000“”「」"《》]/.test(name)))) return
      result.push(name)
    }
  }
  return result
}

// Later explicit lists replace earlier ones. A standalone exclusion forbids
// only the named channels and leaves all other choices open.
export function channelMismatch(text:string, channels:string[]) {
  let required:Set<string>|undefined
  const denied=new Set<string>()
  const labels:string[]=[]
  const masked=text.replace(quoted,token=>{
    const index=labels.push(token.slice(1,-1).trim())-1
    return `\u0000${index}\u0000`
  })
  for (const sentence of masked.split(/[。;!\n]|\.(?=\s|$)/)) {
    const matches=[...sentence.matchAll(restriction)]
    for (const [i,match] of matches.entries()) {
      const prefix=sentence.slice(Math.max(0,match.index-32),match.index)
      if (/(?:不要|并非|不是|不|not |don't |例如|比如|for example )\s*$/.test(prefix) || sentence.trimEnd().endsWith('?')) continue
      if (roleScope.test(prefix)) continue
      if (/不限|不限制|unrestricted/.test(match[0])) {
        required=undefined
        denied.clear()
        continue
      }
      const tail=sentence.slice(match.index+match[0].length,matches[i+1]?.index)
        .replace(/^\s*(?::\s*)?/,'').split(negative)[0]!
      const list=new Set<string>()
      for (const part of tail.split(',')) {
        const value=part.trim().replace(/^and\s+/,'')
        if (!value) continue
        if (prose.test(value) || clause.test(value)) break
        const items=names(value,labels)
        if (!items) {
          required=undefined
          list.clear()
          break
        }
        for (const name of items) list.add(name)
      }
      if (list.size) {
        required=list
        denied.clear()
      }
    }
    if (!matches.length) {
      const removal=/(?:不要|不用|移除|排除|去掉)(?:发布)?渠道\s*:?|\b(?:remove|exclude) (?:the )?(?:publishing )?channels?\b\s*:?/.exec(sentence)
      if (removal && !/(?:不要|不|do not |don't )$/.test(sentence.slice(0,removal.index))) for (const name of names(sentence.slice(removal.index+removal[0].length).split(',')[0]!,labels) ?? []) {
        denied.add(name)
        required?.delete(name)
        if (!required?.size) required=undefined
      }
    }
  }
  const actual=new Set(channels.map(name=>name.normalize('NFKC').trim().toLowerCase()))
  for (const name of actual) if (denied.has(name) || (required && !required.has(name))) return true
  return required!==undefined && required.size!==actual.size
}
