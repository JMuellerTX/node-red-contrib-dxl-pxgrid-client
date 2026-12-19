/* jshint mocha: true */
'use strict'

var should = require('should')
var applyByIpModule = require('../nodes/dxl-ise-anc-apply-endpoint-policy-by-ip')
var applyByMacModule = require('../nodes/dxl-ise-anc-apply-endpoint-policy-by-mac')
var clearByIpModule = require('../nodes/dxl-ise-anc-clear-endpoint-policy-by-ip')
var clearByMacModule = require('../nodes/dxl-ise-anc-clear-endpoint-policy-by-mac')
var applyInModule = require('../nodes/dxl-ise-anc-apply-endpoint-policy-in')
var clearInModule = require('../nodes/dxl-ise-anc-clear-endpoint-policy-in')
var sessionInModule = require('../nodes/dxl-ise-identity-session-in')

function createMockRed (clientNode) {
  var types = {}
  return {
    nodes: {
      registerType: function (name, ctor) {
        types[name] = ctor
      },
      createNode: function (node, config) {
        var listeners = {}
        node.id = config.id || 'pxgrid-node'
        node.errors = []
        node.sent = []
        node.on = function (event, fn) {
          listeners[event] = listeners[event] || []
          listeners[event].push(fn)
        }
        node.emit = function (event) {
          var args = Array.prototype.slice.call(arguments, 1)
          var list = listeners[event] || []
          list.forEach(function (fn) {
            fn.apply(node, args)
          })
        }
        node.status = function () {}
        node.error = function (err, msg) {
          node.errors.push({error: err, msg: msg})
        }
        node.send = function (msg) {
          node.sent.push(msg)
        }
      },
      getNode: function () {
        return clientNode
      }
    },
    getType: function (name) {
      return types[name]
    }
  }
}

function createMockClient (connected) {
  var callbacks = {}
  return {
    connected: connected,
    callbacks: callbacks,
    requests: [],
    registerUserNode: function () {},
    unregisterUserNode: function (node, done) {
      if (done) {
        done()
      }
    },
    addEventCallback: function (topic, cb) {
      callbacks[topic] = callbacks[topic] || []
      callbacks[topic].push(cb)
    },
    removeEventCallback: function (topic, cb) {
      if (!callbacks[topic]) {
        return
      }
      var idx = callbacks[topic].indexOf(cb)
      if (idx !== -1) {
        callbacks[topic].splice(idx, 1)
      }
    },
    asyncRequest: function (request, cb) {
      this.requests.push({request: request, cb: cb})
    }
  }
}

describe('dxl-pxgrid nodes (offline)', function () {
  it('validates whitespace inputs and attaches msg on error', function () {
    var client = createMockClient(false)
    var RED = createMockRed(client)
    applyByIpModule(RED)
    applyByMacModule(RED)
    clearByIpModule(RED)
    clearByMacModule(RED)

    var ipNode = new (RED.getType('dxl-ise-anc-apply-endpoint-policy-by-ip'))({client: 'c1', policyName: 'p1'})
    var msg1 = {ipAddress: '   '}
    ipNode.emit('input', msg1)
    ipNode.errors.length.should.equal(1)
    should(ipNode.errors[0].msg).equal(msg1)

    var macNode = new (RED.getType('dxl-ise-anc-clear-endpoint-policy-by-mac'))({client: 'c1', policyName: 'p1'})
    var msg2 = {macAddress: '00:11:22:33:44:55'}
    macNode.emit('input', msg2)
    macNode.errors.length.should.equal(1)
    macNode.errors[0].error.should.match(/not connected/)
    should(macNode.errors[0].msg).equal(msg2)

    var clearIpNode = new (RED.getType('dxl-ise-anc-clear-endpoint-policy-by-ip'))({client: 'c1'})
    var msg3 = {ipAddress: '10.0.0.1', policyName: '  '}
    clearIpNode.emit('input', msg3)
    clearIpNode.errors.length.should.equal(1)
    should(clearIpNode.errors[0].msg).equal(msg3)
  })

  it('catches synchronous serialization errors in action nodes', function () {
    var client = createMockClient(true)
    var RED = createMockRed(client)
    applyByMacModule(RED)
    var node = new (RED.getType('dxl-ise-anc-apply-endpoint-policy-by-mac'))({client: 'c1', policyName: 'p1'})
    var circular = {}
    circular.self = circular
    var msg = {macAddress: circular}
    node.emit('input', msg)
    node.errors.length.should.equal(1)
    should(node.errors[0].msg).equal(msg)
  })

  it('removes callbacks on close for all event-in nodes', function () {
    var client = createMockClient(true)
    var RED = createMockRed(client)
    applyInModule(RED)
    clearInModule(RED)
    sessionInModule(RED)

    var nodes = [
      {node: new (RED.getType('dxl-ise-anc-apply-endpoint-policy in'))({client: 'c1'}), topic: '/mcafee/event/pxgrid/anc/applyendpointpolicy'},
      {node: new (RED.getType('dxl-ise-anc-clear-endpoint-policy in'))({client: 'c1'}), topic: '/mcafee/event/pxgrid/anc/clearendpointpolicy'},
      {node: new (RED.getType('dxl-ise-identity-session in'))({client: 'c1'}), topic: '/mcafee/event/pxgrid/identity/session'}
    ]

    nodes.forEach(function (entry) {
      client.callbacks[entry.topic].length.should.equal(1)
      client.callbacks[entry.topic][0]({payload: Buffer.from('{bad')})
      entry.node.errors.length.should.equal(1)
      entry.node.emit('close', function () {})
      client.callbacks[entry.topic].length.should.equal(0)
    })
  })
})
